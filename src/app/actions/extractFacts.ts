"use server";

import { sql } from "drizzle-orm";
import { z } from "zod";
import {
  extractFacts,
  postProcessExtractedFacts,
  type DocumentExtraction,
  type ExtractedDocument,
  type ExtractedFact,
} from "@/lib/ai/extract-facts";
import {
  ALLOWED_FACT_KEYS as ALLOWED_FACT_KEY_VALUES,
  DATE_FACT_KEYS,
} from "@/lib/fact-keys";
import { isoDateStringSchema, StudentFactSchema } from "@/lib/schemas";

const MAX_FILES = 6;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const allowedMimeTypes = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
]);
const allowedFactKeySet = new Set<string>(ALLOWED_FACT_KEY_VALUES);
const dateFactKeySet = new Set<string>(DATE_FACT_KEYS);

export type UploadedFileStatus = {
  filename: string;
  status: "done" | "failed";
  error?: string;
};

export type ExtractFactsActionResult =
  | {
      ok: true;
      documents: { filename: string; document_type: DocumentExtraction["document_type"] }[];
      facts: ExtractedFact[];
      warnings: string[];
      file_statuses: UploadedFileStatus[];
    }
  | { ok: false; error: string };

const ConfirmedFactSchema = StudentFactSchema.extend({
  evidence: z.string().max(20_000),
  confidence: z.enum(["high", "medium", "low"]),
}).superRefine((fact, context) => {
  if (!allowedFactKeySet.has(fact.key)) {
    context.addIssue({
      code: "custom",
      path: ["key"],
      message: "This fact key is not allowed.",
    });
  }
  if (fact.source_document.length > 255) {
    context.addIssue({
      code: "custom",
      path: ["source_document"],
      message: "Source filename is too long.",
    });
  }
  if (
    dateFactKeySet.has(fact.key) &&
    (typeof fact.value !== "string" ||
      !isoDateStringSchema.safeParse(fact.value).success)
  ) {
    context.addIssue({
      code: "custom",
      path: ["value"],
      message: "Date facts must use the YYYY-MM-DD format.",
    });
  }
});

const ConfirmedDocumentSchema = z.object({
  filename: z.string().min(1).max(255),
  document_type: z.string().min(1).max(64),
});

export async function extractFactsAction(
  formData: FormData,
): Promise<ExtractFactsActionResult> {
  try {
    const uploaded = formData.getAll("files");
    const files = uploaded.filter((value): value is File => value instanceof File);
    if (files.length === 0) {
      return { ok: false, error: "Choose at least one PDF, JPG, or PNG file." };
    }
    if (uploaded.length !== files.length) {
      return { ok: false, error: "The upload contains an invalid file entry." };
    }
    if (files.length > MAX_FILES) {
      return { ok: false, error: "Upload no more than 6 files at a time." };
    }

    const results = await Promise.all(
      files.map(async (file) => {
        const filename =
          file.name.split(/[\\/]/).pop()?.trim().slice(0, 255) ||
          "uploaded-document";

        if (!allowedMimeTypes.has(file.type)) {
          return {
            filename,
            status: "failed" as const,
            error: "Unsupported file type. Upload a PDF, JPG, or PNG.",
          };
        }
        if (file.size === 0) {
          return {
            filename,
            status: "failed" as const,
            error: "The selected file is empty.",
          };
        }
        if (file.size > MAX_FILE_BYTES) {
          return {
            filename,
            status: "failed" as const,
            error: "The file exceeds the 10 MB size limit.",
          };
        }

        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const result = await extractFacts(bytes, file.type, filename);
          if (!result.ok) {
            return { filename, status: "failed" as const, error: result.error };
          }

          return {
            filename,
            status: "done" as const,
            document_type: result.document_type,
            facts: result.facts,
          };
        } catch {
          return {
            filename,
            status: "failed" as const,
            error: `Could not read ${filename}. Try a clearer PDF or image.`,
          };
        }
      }),
    );

    const documents: ExtractedDocument[] = results
      .filter(
        (
          result,
        ): result is ExtractedDocument & { status: "done" } =>
          result.status === "done",
      )
      .map(({ filename, document_type, facts }) => ({
        filename,
        document_type,
        facts,
      }));
    const processed = postProcessExtractedFacts(documents);
    const fileStatuses: UploadedFileStatus[] = results.map((result) =>
      result.status === "failed"
        ? {
            filename: result.filename,
            status: result.status,
            error: result.error,
          }
        : { filename: result.filename, status: result.status },
    );
    const warnings = [
      ...processed.warnings,
      ...results
        .filter((result) => result.status === "failed")
        .map((result) => `${result.filename}: ${result.error}`),
    ];

    try {
      const { db } = await import("@/lib/db");
      const { auditLog } = await import("@/lib/db/schema");
      await db.insert(auditLog).values(
        results.map((result) => ({
          action: "student_document_read",
          entityType: "student_document",
          metadata: {
            filename: result.filename,
            document_type:
              result.status === "done" ? result.document_type : "unknown",
            fact_count:
              result.status === "done"
                ? postProcessExtractedFacts([
                    {
                      filename: result.filename,
                      document_type: result.document_type,
                      facts: result.facts,
                    },
                  ]).facts.length
                : 0,
          },
        })),
      );
    } catch (error) {
      console.error(
        "Could not write document extraction audit entries.",
        error instanceof Error ? error.name : "UnknownError",
      );
      return {
        ok: false,
        error:
          "Documents were read, but the audit log could not be written. Please try again.",
      };
    }

    return {
      ok: true,
      documents: documents.map(({ filename, document_type }) => ({
        filename,
        document_type,
      })),
      facts: processed.facts,
      warnings,
      file_statuses: fileStatuses,
    };
  } catch (error) {
    console.error(
      "Document extraction action failed.",
      error instanceof Error ? error.name : "UnknownError",
    );
    return {
      ok: false,
      error: "Documents could not be processed. Please try again.",
    };
  }
}

export type ConfirmFactsResult =
  | { ok: true; savedCount: number }
  | { ok: false; error: string };

export async function confirmFactsAction(
  serializedFacts: string,
  serializedDocuments: string,
): Promise<ConfirmFactsResult> {
  try {
    if (serializedFacts.length > 500_000 || serializedDocuments.length > 20_000) {
      return { ok: false, error: "The confirmation submission is too large." };
    }

    const parsedJson: unknown = JSON.parse(serializedFacts);
    const parsedFacts = z.array(ConfirmedFactSchema).max(500).safeParse(parsedJson);
    if (!parsedFacts.success) {
      return {
        ok: false,
        error: `Please correct invalid facts before saving: ${parsedFacts.error.issues[0]?.message ?? "invalid facts"}`,
      };
    }
    const parsedDocumentsJson: unknown = JSON.parse(serializedDocuments);
    const parsedDocuments = z
      .array(ConfirmedDocumentSchema)
      .max(6)
      .safeParse(parsedDocumentsJson);
    if (!parsedDocuments.success) {
      return {
        ok: false,
        error: "Please correct invalid document details before confirming.",
      };
    }
    if (parsedFacts.data.length === 0 && parsedDocuments.data.length === 0) {
      return { ok: false, error: "Add facts or confirm an uploaded document." };
    }

    for (const fact of parsedFacts.data) {
      for (const date of [fact.expiry_date, fact.issued_date ?? null]) {
        if (date !== null && !isoDateStringSchema.safeParse(date).success) {
          return {
            ok: false,
            error: "Fact dates must use the YYYY-MM-DD format.",
          };
        }
      }
    }

    const { db } = await import("@/lib/db");
    const { auditLog, checkResults, documents, facts } =
      await import("@/lib/db/schema");
    const rows = parsedFacts.data.map((fact) => ({
      key: fact.key,
      value: String(fact.value),
      sourceDocument: fact.source_document,
      expiryDate: fact.expiry_date,
      issuedDate: fact.issued_date ?? null,
      evidence: fact.evidence,
      confidence: fact.confidence,
    }));

    if (rows.length > 0) {
      await db.insert(facts).values(rows);
    }
    if (parsedDocuments.data.length > 0) {
      await db
        .insert(documents)
        .values(
          parsedDocuments.data.map((document) => ({
            filename: document.filename,
            documentType: document.document_type,
          })),
        )
        .onConflictDoUpdate({
          target: documents.filename,
          set: { documentType: sql`excluded.document_type` },
        });
    }
    await db.delete(checkResults);
    await db.insert(auditLog).values({
      action: "student_facts_confirmed",
      entityType: "student_facts",
      metadata: {
        factCount: rows.length,
        documentCount: parsedDocuments.data.length,
      },
    });
    return { ok: true, savedCount: rows.length };
  } catch (error) {
    console.error(
      "Could not save confirmed student facts.",
      error instanceof Error ? error.name : "UnknownError",
    );
    return {
      ok: false,
      error: "Confirmed facts could not be saved. Please try again.",
    };
  }
}
