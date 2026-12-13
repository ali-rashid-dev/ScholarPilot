import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { google } from "@ai-sdk/google";
import { generateObject } from "ai";
import { Agent, fetch } from "undici";
import {
  ALLOWED_FACT_KEYS,
  DOCUMENT_TYPES,
  RequirementsExtractionSchema,
  type RequirementsExtraction,
  type VerifiedRequirementsExtraction,
} from "@/lib/schemas";

const SYSTEM_PROMPT = `You extract scholarship requirements from official program text. Rules:
1. Extract only what the text explicitly states. Never infer or invent requirements.
2. Every requirement needs a source_quote copied EXACTLY, word for word, from the text. Do not paraphrase or fix typos in the quote.
3. Split combined requirements into separate items (e.g. 'IELTS 6.5 and a valid passport' becomes two).
4. mandatory is true only if the text says required/must/mandatory. Use false for 'preferred', 'recommended', 'optional'.
5. Use type 'score' for numeric thresholds (CGPA, IELTS, GRE), 'document' for items to upload (transcript, CV, recommendation letters, passport), 'eligibility' for conditions (nationality, age, degree level), 'deadline' for dates.
6. Put the main application deadline in the deadline field as YYYY-MM-DD. If there is no clear deadline, use an empty string. Do not guess.
7. If a threshold is stated, fill it in. If not, set threshold to null.
8. ids are short kebab-case slugs, unique within the list.
9. Set fact_key to one of these allowed fact keys if the requirement checks a value: ${ALLOWED_FACT_KEYS.join(", ")}.
10. Set document_type only to one of these exact document types when it asks for an uploaded document: ${DOCUMENT_TYPES.join(", ")}. Use null otherwise.`;

const MAX_SOURCE_CHARS = 30_000;
const MAX_FETCH_BYTES = 2_000_000;
const MAX_PDF_BYTES = 10 * 1024 * 1024;
const MIN_PAGE_TEXT_CHARS = 100;
const MAX_REDIRECTS = 3;

class SourceError extends Error {}

export type RequirementSource =
  | { type: "paste"; text: string }
  | { type: "url"; url: string }
  | { type: "pdf"; file: File };

export type ExtractRequirementsResult =
  | ({ ok: true } & VerifiedRequirementsExtraction)
  | { ok: false; error: string };

type VerificationResult = Pick<
  VerifiedRequirementsExtraction,
  "requirements" | "warnings"
>;

function normalizeQuote(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function includesQuoteAtWordBoundaries(
  normalizedSource: string,
  normalizedQuote: string,
): boolean {
  if (!normalizedQuote) return false;

  let start = normalizedSource.indexOf(normalizedQuote);
  while (start !== -1) {
    const end = start + normalizedQuote.length;
    const startsWithWordCharacter = /\w/.test(normalizedQuote.charAt(0));
    const endsWithWordCharacter = /\w/.test(normalizedQuote.charAt(normalizedQuote.length - 1));
    const startsAtBoundary =
      !startsWithWordCharacter ||
      start === 0 ||
      !/\w/.test(normalizedSource.charAt(start - 1));
    const endsAtBoundary =
      !endsWithWordCharacter ||
      end === normalizedSource.length ||
      !/\w/.test(normalizedSource.charAt(end));

    if (startsAtBoundary && endsAtBoundary) return true;
    start = normalizedSource.indexOf(normalizedQuote, start + 1);
  }
  return false;
}

export function verifyRequirementQuotes(
  extraction: RequirementsExtraction,
  sourceText: string | null,
  sourceWasTruncated = false,
): VerificationResult {
  const normalizedSource = normalizeQuote(sourceText ?? "");
  const requirements = extraction.requirements.map((requirement) => ({
    ...requirement,
    verified:
      sourceText !== null &&
      includesQuoteAtWordBoundaries(
        normalizedSource,
        normalizeQuote(requirement.source_quote),
      ),
  }));
  const warnings: string[] = [];

  if (!extraction.deadline) {
    warnings.push("No clear application deadline was found.");
  }
  if (requirements.length === 0) {
    warnings.push("No requirements were found in the source.");
  }
  if (requirements.some((requirement) => !requirement.verified)) {
    warnings.push(
      sourceText === null
        ? "Quotes from the PDF cannot be verified locally. Review them against the original document."
        : "One or more quotes could not be verified against the source text. Review them against the original source.",
    );
  }
  if (sourceWasTruncated) {
    warnings.push(
      `The source text was limited to the first ${MAX_SOURCE_CHARS.toLocaleString()} characters.`,
    );
  }

  return { requirements, warnings };
}

function isPublicIpv4(address: string): boolean {
  const octets = address.split(".").map(Number);
  if (octets.length !== 4 || octets.some((part) => part < 0 || part > 255)) {
    return false;
  }

  const [first, second, third] = octets;
  return !(
    first === 0 ||
    first === 10 ||
    first === 127 ||
    first >= 224 ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 192 && second === 0 && (third === 0 || third === 2)) ||
    (first === 192 && second === 88 && third === 99) ||
    (first === 198 && (second === 18 || second === 19)) ||
    (first === 198 && second === 51 && third === 100) ||
    (first === 203 && second === 0 && third === 113)
  );
}

function isPublicIpv6(address: string): boolean {
  const normalized = address.toLowerCase();
  const mappedIpv4 = normalized.match(/::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mappedIpv4) {
    return isPublicIpv4(mappedIpv4[1]);
  }

  const groups = normalized.split(":").filter(Boolean);
  const firstGroup = Number.parseInt(groups[0] ?? "", 16);
  return (
    Number.isFinite(firstGroup) &&
    firstGroup >= 0x2000 &&
    firstGroup <= 0x3fff &&
    !normalized.startsWith("2001:db8:") &&
    !normalized.startsWith("2001:0:") &&
    !normalized.startsWith("2002:")
  );
}

interface ValidatedPublicUrl {
  url: URL;
  addresses: { address: string; family: number }[];
}

async function validatePublicUrl(value: string): Promise<ValidatedPublicUrl> {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new SourceError("Enter a valid public web URL.");
  }

  if (
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.username ||
    url.password
  ) {
    throw new SourceError("Only public HTTP or HTTPS URLs are supported.");
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local")
  ) {
    throw new SourceError("Only public web URLs are supported.");
  }

  const ipVersion = isIP(hostname);
  let addresses: { address: string; family: number }[];
  try {
    addresses = ipVersion
      ? [{ address: hostname, family: ipVersion }]
      : await lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new SourceError(
      "The page domain could not be reached. Please paste the program text instead.",
    );
  }

  if (
    addresses.length === 0 ||
    addresses.some(({ address, family }) =>
      family === 4 ? !isPublicIpv4(address) : !isPublicIpv6(address),
    )
  ) {
    throw new SourceError("Only public web URLs are supported.");
  }

  url.hash = "";
  return { url, addresses };
}

async function readLimitedResponse(
  response: Awaited<ReturnType<typeof fetch>>,
): Promise<string> {
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_FETCH_BYTES) {
    await response.body?.cancel();
    throw new SourceError("The page is too large to fetch. Paste its text instead.");
  }

  if (!response.body) {
    return "";
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let byteCount = 0;
  let text = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }

    byteCount += value.byteLength;
    if (byteCount > MAX_FETCH_BYTES) {
      await reader.cancel();
      throw new SourceError("The page is too large to fetch. Paste its text instead.");
    }
    text += decoder.decode(value, { stream: true });
  }

  return text + decoder.decode();
}

function decodeHtmlEntities(value: string): string {
  const namedEntities: Record<string, string> = {
    amp: "&",
    apos: "'",
    gt: ">",
    hellip: "…",
    ldquo: '"',
    lsquo: "'",
    lt: "<",
    mdash: "—",
    nbsp: " ",
    ndash: "–",
    quot: '"',
    rdquo: '"',
    rsquo: "'",
  };

  return value.replace(
    /&(#(?:x[\da-f]+|\d+)|[a-z][a-z\d]+);/gi,
    (entity, name: string) => {
      if (name.startsWith("#")) {
        const codePoint = name[1]?.toLowerCase() === "x"
          ? Number.parseInt(name.slice(2), 16)
          : Number.parseInt(name.slice(1), 10);
        return Number.isInteger(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
          ? String.fromCodePoint(codePoint)
          : entity;
      }

      return namedEntities[name.toLowerCase()] ?? entity;
    },
  );
}

function htmlToPlainText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|noscript|nav|header|footer)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<(br|hr)\b[^>]*\/?>/gi, "\n")
      .replace(/<\/(p|div|section|article|li|h[1-6]|tr|table)\s*>/gi, "\n")
      .replace(/<[^>]*>/g, " ")
      .replace(/[ \t\f\v]+/g, " ")
      .replace(/\s*\n\s*/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
  );
}

function createPinnedDispatcher(
  addresses: ValidatedPublicUrl["addresses"],
): Agent {
  return new Agent({
    connect: {
      lookup: (_hostname, options, callback) => {
        if (options.all) {
          callback(null, addresses);
        } else {
          const address = addresses[0];
          if (!address) {
            callback(new Error("No validated public address is available."), "");
            return;
          }
          callback(null, address.address, address.family);
        }
      },
    },
  });
}

async function fetchPageText(value: string): Promise<{
  text: string;
  truncated: boolean;
}> {
  let validatedUrl = await validatePublicUrl(value);

  for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount += 1) {
    const dispatcher = createPinnedDispatcher(validatedUrl.addresses);
    let responseStatus = 0;
    let redirectLocation: string | null = null;
    let contentType = "";
    let responseText = "";
    try {
      const response = await fetch(validatedUrl.url, {
        dispatcher,
        headers: {
          accept: "text/html, application/xhtml+xml, text/plain;q=0.9",
          "user-agent": "ScholarPilot/1.0",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
      responseStatus = response.status;

      if (responseStatus >= 300 && responseStatus < 400) {
        redirectLocation = response.headers.get("location");
        await response.body?.cancel();
      } else {
        if (!response.ok) {
          await response.body?.cancel();
          throw new SourceError(
            "The page could not be fetched. Please paste the program text instead.",
          );
        }

        contentType = (
          response.headers.get("content-type")?.split(";", 1)[0] ?? ""
        )
          .trim()
          .toLowerCase();
        if (
          contentType &&
          contentType !== "text/html" &&
          contentType !== "application/xhtml+xml" &&
          contentType !== "text/plain"
        ) {
          await response.body?.cancel();
          throw new SourceError(
            "The URL did not return a readable web page. Please paste the program text instead.",
          );
        }

        responseText = await readLimitedResponse(response);
      }
    } finally {
      await dispatcher.close();
    }

    if (responseStatus >= 300 && responseStatus < 400) {
      if (!redirectLocation || redirectCount === MAX_REDIRECTS) {
        throw new SourceError(
          "The page redirected too many times. Paste its text instead.",
        );
      }
      validatedUrl = await validatePublicUrl(
        new URL(redirectLocation, validatedUrl.url).toString(),
      );
      continue;
    }

    const pageText =
      contentType === "text/html" || contentType === "application/xhtml+xml"
        ? htmlToPlainText(responseText)
        : responseText;
    if (pageText.length < MIN_PAGE_TEXT_CHARS) {
      throw new SourceError(
        "The page returned almost no readable text. Please paste the program text instead.",
      );
    }

    return {
      text: pageText.slice(0, MAX_SOURCE_CHARS),
      truncated: pageText.length > MAX_SOURCE_CHARS,
    };
  }

  throw new SourceError("The page redirected too many times. Paste its text instead.");
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Requirement extraction failed. Please try again.";
}

export async function extractRequirements(
  source: RequirementSource,
): Promise<ExtractRequirementsResult> {
  try {
    let promptText: string | undefined;
    let sourceText: string | null = null;
    let sourceWasTruncated = false;
    let pdfData: Uint8Array | undefined;

    if (source.type === "paste") {
      const text = source.text.trim();
      if (!text) {
        return { ok: false, error: "Paste the program text to continue." };
      }
      if (text.length > MAX_SOURCE_CHARS) {
        return {
          ok: false,
          error: `Program text must be ${MAX_SOURCE_CHARS.toLocaleString()} characters or fewer.`,
        };
      }
      promptText = text;
      sourceText = text;
    } else if (source.type === "url") {
      try {
        const page = await fetchPageText(source.url);
        promptText = page.text;
        sourceText = page.text;
        sourceWasTruncated = page.truncated;
      } catch (error) {
        return {
          ok: false,
          error:
            error instanceof SourceError
              ? error.message
              : error instanceof Error && error.name === "TimeoutError"
                ? "The page took too long to load. Please paste the program text instead."
                : "The page could not be fetched. Please paste the program text instead.",
        };
      }
    } else {
      if (source.file.type !== "application/pdf") {
        return { ok: false, error: "Upload a PDF file." };
      }
      if (source.file.size === 0) {
        return { ok: false, error: "The selected PDF is empty." };
      }
      if (source.file.size > MAX_PDF_BYTES) {
        return { ok: false, error: "PDF files must be 10 MB or smaller." };
      }
      pdfData = new Uint8Array(await source.file.arrayBuffer());
    }

    const result = pdfData
      ? await generateObject({
          model: google("gemini-3.5-flash-lite"),
          schema: RequirementsExtractionSchema,
          system: SYSTEM_PROMPT,
          messages: [
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: "Extract requirements from this official program PDF.",
                },
                {
                  type: "file",
                  data: pdfData,
                  mediaType: "application/pdf",
                },
              ],
            },
          ],
          temperature: 0,
        })
      : await generateObject({
          model: google("gemini-3.5-flash-lite"),
          schema: RequirementsExtractionSchema,
          system: SYSTEM_PROMPT,
          prompt: promptText ?? "",
          temperature: 0,
        });

    const verified = verifyRequirementQuotes(
      result.object,
      sourceText,
      sourceWasTruncated,
    );

    return {
      ok: true,
      program_name: result.object.program_name,
      deadline: result.object.deadline,
      requirements: verified.requirements,
      warnings: verified.warnings,
    };
  } catch (error) {
    return { ok: false, error: getErrorMessage(error) };
  }
}
