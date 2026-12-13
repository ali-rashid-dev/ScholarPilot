"use server";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  extractFacts,
  formatExtractFactsError,
  logExtractFactsError,
  postProcessExtractedFacts,
  type DocumentExtraction,
  type ExtractedDocument,
  type UploadedExtractedFact,
} from "@/lib/ai/extract-facts";
import {
  ALLOWED_FACT_KEYS as ALLOWED_FACT_KEY_VALUES,
  DATE_FACT_KEYS,
} from "@/lib/fact-keys";
import {
  DOCUMENT_TYPES,
  isoDateStringSchema,
  StudentFactSchema,
} from "@/lib/schemas";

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
  upload_id: string;
  filename: string;
  status: "done" | "failed";
  error?: string;
};

export type ExtractFactsActionResult =
  | {
      ok: true;
      documents: {
        upload_id: string;
        filename: string;
        document_type: DocumentExtraction["document_type"];
      }[];
      facts: UploadedExtractedFact[];
      warnings: string[];
      file_statuses: UploadedFileStatus[];
    }
  | { ok: false; error: string };

const ConfirmedFactSchema = StudentFactSchema.extend({
  upload_id: z.string().uuid().nullable(),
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
  upload_id: z.string().uuid(),
  filename: z.string().min(1).max(255),
  document_type: z.enum(DOCUMENT_TYPES),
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
        const upload_id: string = randomUUID();
        const filename =
          file.name.split(/[\\/]/).pop()?.trim().slice(0, 255) ||
          "uploaded-document";

        if (!allowedMimeTypes.has(file.type)) {
          return {
            filename,
            upload_id,
            status: "failed" as const,
            error: "Unsupported file type. Upload a PDF, JPG, or PNG.",
          };
        }
        if (file.size === 0) {
          return {
            filename,
            upload_id,
            status: "failed" as const,
            error: "The selected file is empty.",
          };
        }
        if (file.size > MAX_FILE_BYTES) {
          return {
            filename,
            upload_id,
            status: "failed" as const,
            error: "The file exceeds the 10 MB size limit.",
          };
        }

        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const result = await extractFacts(bytes, file.type, filename);
          if (!result.ok) {
            return {
              filename,
              upload_id,
              status: "failed" as const,
              error: result.error,
            };
          }

          return {
            filename,
            upload_id,
            status: "done" as const,
            document_type: result.document_type,
            facts: result.facts,
          };
        } catch (error) {
          const detail = logExtractFactsError(
            `Could not read uploaded file ${filename}.`,
            error,
          );
          return {
            filename,
            upload_id,
            status: "failed" as const,
            error: formatExtractFactsError(
              `Could not read ${filename}. Try a clearer PDF or image.`,
              detail,
            ),
          };
        }
      }),
    );

    const documents: ExtractedDocument[] = results.flatMap((result) =>
      result.status === "done"
        ? [{
            upload_id: result.upload_id,
            filename: result.filename,
            document_type: result.document_type,
            facts: result.facts,
          }]
        : [],
    );
    const processed = postProcessExtractedFacts(documents);
    const fileStatuses: UploadedFileStatus[] = results.map((result) =>
      result.status === "failed"
        ? {
            upload_id: result.upload_id,
            filename: result.filename,
            status: result.status,
            error: result.error,
          }
        : {
            upload_id: result.upload_id,
            filename: result.filename,
            status: result.status,
          },
    );
    const warnings = [
      ...processed.warnings,
      ...results
        .filter((result) => result.status === "failed")
        .map((result) => `${result.filename}: ${result.error}`),
    ];

    try {
      const { logEvent } = await import("@/lib/audit");
      await logEvent({
        timestamp: new Date().toISOString(),
        actor: "agent",
        action: "student_documents_read",
        entity_type: "student_documents",
        entity_id: null,
        summary: `${documents.length} documents read; ${processed.facts.length} facts extracted`,
      });
    } catch (error) {
      logExtractFactsError(
        "Could not write document extraction audit entries.",
        error,
      );
      return {
        ok: false,
        error:
          "Documents were read, but the audit log could not be written. Please try again.",
      };
    }

    return {
      ok: true,
      documents: documents.map(({ upload_id, filename, document_type }) => ({
        upload_id,
        filename,
        document_type,
      })),
      facts: processed.facts,
      warnings,
      file_statuses: fileStatuses,
    };
  } catch (error) {
    const detail = logExtractFactsError(
      "Document extraction action failed.",
      error,
    );
    return {
      ok: false,
      error: formatExtractFactsError(
        "Documents could not be processed. Please try again.",
        detail,
      ),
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
    const {
      applicationSettings,
      checkResults,
      documents,
      facts,
      plannedTasks,
    } = await import("@/lib/db/schema");
    const rows = parsedFacts.data.map((fact) => ({
      uploadId: fact.upload_id,
      key: fact.key,
      value: String(fact.value),
      sourceDocument: fact.source_document,
      expiryDate: fact.expiry_date,
      issuedDate: fact.issued_date ?? null,
      evidence: fact.evidence,
      confidence: fact.confidence,
    }));

    const documentUploadIds = new Set(
      parsedDocuments.data.map((document) => document.upload_id),
    );
    if (
      parsedFacts.data.some(
        (fact) => fact.upload_id !== null && !documentUploadIds.has(fact.upload_id),
      )
    ) {
      return {
        ok: false,
        error: "Each document fact must be associated with a confirmed upload.",
      };
    }

    const confirmationQueries = [
      db.delete(facts),
      db.delete(documents),
      db.delete(plannedTasks),
      ...(parsedDocuments.data.length > 0
        ? [
            db.insert(documents).values(
              parsedDocuments.data.map((document) => ({
                uploadId: document.upload_id,
                filename: document.filename,
                documentType: document.document_type,
              })),
            ),
          ]
        : []),
      ...(rows.length > 0 ? [db.insert(facts).values(rows)] : []),
      db.delete(checkResults),
      db
        .update(applicationSettings)
        .set({ planRevision: randomUUID(), updatedAt: new Date() }),
    ] as const;
    await db.batch(confirmationQueries);
    try {
      const { logEvent } = await import("@/lib/audit");
      await logEvent({
        timestamp: new Date().toISOString(),
        actor: "human",
        action: "student_facts_confirmed",
        entity_type: "student_facts",
        entity_id: null,
        summary: `${rows.length} facts and ${parsedDocuments.data.length} documents confirmed`,
      });
    } catch (error) {
      console.error(
        "Confirmed facts were saved, but their audit record could not be written.",
        error instanceof Error ? error.name : "UnknownError",
      );
    }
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
