import { google } from "@ai-sdk/google";
import { generateObject } from "ai";
import { z } from "zod";
import {
  ALLOWED_FACT_KEYS,
  DOCUMENT_TYPES,
  ISO_DATE_REGEX,
  StudentFactSchema,
} from "@/lib/schemas";
import { DATE_FACT_KEYS } from "@/lib/fact-keys";

const allowedFactKeySet = new Set<string>(ALLOWED_FACT_KEYS);
const dateFactKeys = new Set<string>(DATE_FACT_KEYS);
const numericFactKeys = new Set([
  "cgpa",
  "ielts_overall",
  "toefl_total",
  "work_experience_years",
  "publications_count",
  "recommendation_letters_count",
]);
const identifyingLabelPattern =
  /\b(?:passport\s*(?:number|no\.?|#)|national\s*(?:id|identity)(?:\s*(?:number|no\.?|#))?|identity\s*(?:number|no\.?|#)|(?:mailing|residential|street)?\s*address)\b/i;
const streetAddressPattern =
  /\b\d{1,6}\s+(?:[a-z0-9.'-]+\s+){0,4}(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|boulevard|blvd|apartment|apt|suite|unit)\b/i;
const extractedFactSchema = StudentFactSchema.extend({
  expiry_date: z
    .string()
    .nullable()
    .describe("Expiry date in YYYY-MM-DD format, or null if not applicable."),
  issued_date: z
    .string()
    .nullable()
    .optional()
    .describe("Issue date in YYYY-MM-DD format when known."),
  evidence: z.string().describe("Exact text on the document supporting this fact."),
  confidence: z
    .enum(["high", "medium", "low"])
    .describe("Confidence based on the readability and clarity of the evidence."),
});

const modelExtractedFactSchema = z.object({
  key: z.string().describe("Normalized student fact key."),
  value: z.string().describe("Student fact value as text."),
  source_document: z.string().describe("Filename where the fact was found."),
  expiry_date: z.string().nullable().describe("Expiry date, or null if not applicable."),
  issued_date: z.string().nullable().optional().describe("Issue date when known."),
  evidence: z.string().describe("Exact text on the document supporting this fact."),
  confidence: z
    .enum(["high", "medium", "low"])
    .describe("Confidence based on the readability and clarity of the evidence."),
});

export const DocumentExtractionSchema = z.object({
  document_type: z
    .enum(DOCUMENT_TYPES)
    .describe("Type of student document."),
  facts: z
    .array(modelExtractedFactSchema)
    .describe("Facts explicitly visible in the document."),
});

export type ExtractedFact = z.infer<typeof extractedFactSchema>;
export type DocumentExtraction = z.infer<typeof DocumentExtractionSchema>;

export interface ExtractedDocument {
  upload_id: string;
  filename: string;
  document_type: DocumentExtraction["document_type"];
  facts: ExtractedFact[];
}

export type UploadedExtractedFact = ExtractedFact & { upload_id: string };

export interface ProcessedFacts {
  facts: UploadedExtractedFact[];
  warnings: string[];
}

export type ExtractFactsFileResult =
  | { ok: true; document_type: DocumentExtraction["document_type"]; facts: ExtractedFact[] }
  | { ok: false; error: string };

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const allowedMimeTypes = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
]);
const SYSTEM_PROMPT = `You read student documents and extract facts. Rules:
1. Extract only values visible in the document. Never guess or calculate.
2. If a value is unreadable or absent, omit that fact. Do not invent it.
3. Use ONLY these normalized keys: ${ALLOWED_FACT_KEYS.join(", ")}.
4. Dates must be YYYY-MM-DD. If only month and year are shown, use the last day of that month.
5. For test scores (IELTS, TOEFL), set expiry_date to test date + 2 years. For passport_expiry, set expiry_date to the passport expiry date. Otherwise expiry_date is null.
6. Set confidence to 'low' if the image is blurry, the text is partly cut off, or you had to interpret handwriting.
7. evidence must be copied exactly from the document.
8. Never extract passport numbers, national ID numbers, or addresses. Do not include them in evidence.
9. Keep evidence to the shortest exact text needed to support the fact.
10. Use the supplied filename as source_document.`;

function isIsoDate(value: string): boolean {
  return ISO_DATE_REGEX.test(value);
}

function normalizeValue(value: string | number): string {
  return String(value).trim().toLocaleLowerCase();
}

function numericValue(value: string | number): number {
  return typeof value === "number" ? value : Number(value.trim());
}

function containsRestrictedContent(fact: ExtractedFact): boolean {
  const value = String(fact.value);
  if (
    identifyingLabelPattern.test(value) ||
    identifyingLabelPattern.test(fact.evidence) ||
    streetAddressPattern.test(value) ||
    streetAddressPattern.test(fact.evidence)
  ) {
    return true;
  }

  if (fact.key === "full_name" || fact.key === "nationality") {
    return /\d/.test(value);
  }
  return false;
}

export function postProcessExtractedFacts(
  documents: ExtractedDocument[],
): ProcessedFacts {
  const warnings: string[] = [];
  const facts: UploadedExtractedFact[] = [];
  const dateWarnings = new Set<string>();

  for (const document of documents) {
    for (const fact of document.facts) {
      if (!allowedFactKeySet.has(fact.key)) {
        continue;
      }

      const sourceDocument = document.filename;
      if (containsRestrictedContent(fact)) {
        warnings.push(
          `Potentially sensitive identifying text was omitted from ${sourceDocument} (${fact.key}).`,
        );
        continue;
      }

      const dateFactValue = dateFactKeys.has(fact.key) ? fact.value : null;
      const dateValues = [
        fact.expiry_date,
        fact.issued_date ?? null,
        dateFactValue,
      ];
      if (
        dateValues.some(
          (value) => value !== null && (typeof value !== "string" || !isIsoDate(value)),
        )
      ) {
        dateWarnings.add(
          `Invalid date value dropped from ${sourceDocument} (${fact.key}).`,
        );
        continue;
      }

      const numericFactValue =
        numericFactKeys.has(fact.key) && typeof fact.value === "string"
          ? Number(fact.value)
          : Number.NaN;
      const parsedFact = extractedFactSchema.safeParse({
        ...fact,
        value: Number.isFinite(numericFactValue)
          ? numericFactValue
          : fact.value,
        source_document: sourceDocument,
      });
      if (!parsedFact.success) {
        continue;
      }

      facts.push({ ...parsedFact.data, upload_id: document.upload_id });
    }
  }

  warnings.push(...dateWarnings);

  const cgpaScale = facts.find((fact) => fact.key === "cgpa_scale")?.value;
  const cgpaMaximum =
    normalizeValue(cgpaScale ?? "").includes("100") ||
    (typeof cgpaScale === "number" && cgpaScale === 100)
      ? 100
      : 10;

  const checkedFacts = facts.map((fact) => {
    let invalidReason: string | undefined;
    const value = numericValue(fact.value);

    if (fact.key === "cgpa" && (!Number.isFinite(value) || value < 0 || value > cgpaMaximum)) {
      invalidReason = `CGPA is outside the expected 0-${cgpaMaximum} range.`;
    } else if (
      fact.key === "ielts_overall" &&
      (!Number.isFinite(value) ||
        value < 0 ||
        value > 9 ||
        !Number.isInteger(value * 2))
    ) {
      invalidReason = "IELTS overall score is outside the expected 0-9 range or not in 0.5 steps.";
    } else if (
      fact.key === "toefl_total" &&
      (!Number.isFinite(value) || value < 0 || value > 120)
    ) {
      invalidReason = "TOEFL total score is outside the expected 0-120 range.";
    }

    if (!invalidReason) {
      return fact;
    }

    warnings.push(`${invalidReason} Review ${fact.source_document} (${fact.key}).`);
    return { ...fact, confidence: "low" as const };
  });

  const valuesByKey = new Map<string, Map<string, Set<string>>>();
  for (const fact of checkedFacts) {
    const valuesByDocument =
      valuesByKey.get(fact.key) ?? new Map<string, Set<string>>();
    const values =
      valuesByDocument.get(fact.upload_id) ?? new Set<string>();
    values.add(normalizeValue(fact.value));
    valuesByDocument.set(fact.upload_id, values);
    valuesByKey.set(fact.key, valuesByDocument);
  }
  for (const [key, valuesByDocument] of valuesByKey) {
    const allValues = new Set(
      [...valuesByDocument.values()].flatMap((values) => [...values]),
    );
    if (valuesByDocument.size > 1 && allValues.size > 1) {
      warnings.push(`Conflicting values were found for ${key} across documents.`);
    }
  }

  return { facts: checkedFacts, warnings };
}

export function logExtractFactsError(context: string, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const details: Record<string, unknown> = { message, error };

  if (error instanceof Error && error.cause !== undefined) {
    details.cause = error.cause;
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "responseBody" in error
  ) {
    details.responseBody = error.responseBody;
  }

  console.error(context, details);
  return message;
}

export function formatExtractFactsError(
  genericMessage: string,
  detail: string,
): string {
  return process.env.NODE_ENV === "development" && detail
    ? `${genericMessage}\n${detail}`
    : genericMessage;
}

function getFilename(fileName: string): string {
  const basename = fileName.split(/[\\/]/).pop()?.trim();
  return (basename || "uploaded-document").slice(0, 255);
}

export function matchesFileSignature(
  file: Uint8Array,
  mimeType: string,
): boolean {
  if (mimeType === "application/pdf") {
    return new TextDecoder().decode(file.subarray(0, 5)) === "%PDF-";
  }
  if (mimeType === "image/jpeg") {
    return file[0] === 0xff && file[1] === 0xd8 && file[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return (
      file[0] === 0x89 &&
      file[1] === 0x50 &&
      file[2] === 0x4e &&
      file[3] === 0x47 &&
      file[4] === 0x0d &&
      file[5] === 0x0a &&
      file[6] === 0x1a &&
      file[7] === 0x0a
    );
  }
  return false;
}

export async function extractFacts(
  file: Uint8Array,
  mimeType: string,
  fileName: string,
): Promise<ExtractFactsFileResult> {
  const filename = getFilename(fileName);
  try {
    if (!allowedMimeTypes.has(mimeType)) {
      return {
        ok: false,
        error: "Unsupported file type. Upload a PDF, JPG, or PNG.",
      };
    }
    if (file.byteLength === 0) {
      return { ok: false, error: "The selected file is empty." };
    }
    if (file.byteLength > MAX_FILE_BYTES) {
      return { ok: false, error: `${filename} exceeds the 10 MB file size limit.` };
    }
    if (!matchesFileSignature(file, mimeType)) {
      return {
        ok: false,
        error: `${filename} does not match its declared file type.`,
      };
    }

    const result = await generateObject({
      model: google("gemini-3.8-flash"),
      schema: DocumentExtractionSchema,
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: `Read this student document. The filename is ${filename}. Extract only permitted facts.`,
            },
            mimeType === "application/pdf"
              ? { type: "file", data: file, mediaType: mimeType }
              : { type: "image", image: file, mediaType: mimeType },
          ],
        },
      ],
      temperature: 0,
    });

    return {
      ok: true,
      document_type: result.object.document_type,
      facts: result.object.facts.map((fact) => ({
        ...fact,
        source_document: filename,
      })),
    };
  } catch (error) {
    const detail = logExtractFactsError(
      `Could not extract facts from ${filename}.`,
      error,
    );
    return {
      ok: false,
      error: formatExtractFactsError(
        `Could not read ${filename}. Try a clearer PDF or image.`,
        detail,
      ),
    };
  }
}
