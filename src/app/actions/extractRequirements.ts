"use server";

import {
  extractRequirements,
  type RequirementSource,
} from "@/lib/ai/extract-requirements";
import type { ExtractRequirementsResult } from "@/lib/ai/extract-requirements";

export async function extractRequirementsAction(
  formData: FormData,
): Promise<ExtractRequirementsResult> {
  const sourceType = formData.get("sourceType");

  try {
    let source: RequirementSource;
    if (sourceType === "paste") {
      const text = formData.get("text");
      if (typeof text !== "string") {
        return { ok: false, error: "Paste the program text to continue." };
      }
      source = { type: "paste", text };
    } else if (sourceType === "url") {
      const url = formData.get("url");
      if (typeof url !== "string") {
        return { ok: false, error: "Enter the program page URL." };
      }
      source = { type: "url", url };
    } else if (sourceType === "pdf") {
      const file = formData.get("file");
      if (!(file instanceof File)) {
        return { ok: false, error: "Choose a PDF file to continue." };
      }
      source = { type: "pdf", file };
    } else {
      return { ok: false, error: "Choose a source type to continue." };
    }

    const result = await extractRequirements(source);
    if (!result.ok) {
      return result;
    }

    try {
      const { db } = await import("@/lib/db");
      const { auditLog } = await import("@/lib/db/schema");
      await db.insert(auditLog).values({
        action: "requirements_extracted",
        entityType: "requirement_extraction",
        metadata: {
          sourceType,
          requirementCount: result.requirements.length,
        },
      });
    } catch (error) {
      console.error("Requirements extraction audit write failed.", {
        sourceType,
        error,
      });
    }

    return result;
  } catch (error) {
    console.error("Requirements extraction action failed.", {
      sourceType,
      error,
    });
    return {
      ok: false,
      error:
        "Requirements could not be processed and logged. Please try again.",
    };
  }
}
