"use server";

import { z } from "zod";
import { eq, notInArray, sql } from "drizzle-orm";
import { checkAll, summarize, type CheckSummary } from "@/lib/checker";
import type { CheckResult, Requirement } from "@/lib/schemas";
import {
  CheckResultSchema,
  RequirementSchema,
  isoDateStringSchema,
} from "@/lib/schemas";

export type RunCheckActionResult =
  | {
      ok: true;
      requirements: Requirement[];
      results: CheckResult[];
      summary: CheckSummary;
    }
  | { ok: false; error: string };

export async function confirmRequirementsAction(
  serializedRequirements: string,
  deadline: string,
): Promise<{ ok: true; savedCount: number } | { ok: false; error: string }> {
  try {
    if (serializedRequirements.length > 500_000) {
      return { ok: false, error: "The requirements submission is too large." };
    }
    if (deadline && !isoDateStringSchema.safeParse(deadline).success) {
      return { ok: false, error: "The deadline must use YYYY-MM-DD format." };
    }
    const parsedJson: unknown = JSON.parse(serializedRequirements);
    const parsed = z.array(RequirementSchema).max(500).safeParse(parsedJson);
    if (!parsed.success) {
      return {
        ok: false,
        error: `Please correct invalid requirements: ${parsed.error.issues[0]?.message ?? "invalid requirements"}`,
      };
    }
    if (parsed.data.length === 0) {
      return { ok: false, error: "Add at least one requirement before confirming." };
    }

    const { db } = await import("@/lib/db");
    const { applicationSettings, auditLog, checkResults, requirements } =
      await import("@/lib/db/schema");

    await db.delete(requirements);
    await db.delete(checkResults);
    await db.insert(requirements).values(
      parsed.data.map((requirement) => ({
        id: requirement.id,
        label: requirement.label,
        type: requirement.type,
        mandatory: requirement.mandatory,
        threshold: requirement.threshold,
        sourceQuote: requirement.source_quote,
        factKey: requirement.fact_key,
        documentType: requirement.document_type,
      })),
    );
    await db
      .insert(applicationSettings)
      .values({ id: "default", deadline: deadline || null })
      .onConflictDoUpdate({
        target: applicationSettings.id,
        set: { deadline: deadline || null, updatedAt: new Date() },
      });
    await db.insert(auditLog).values({
      action: "requirements_confirmed",
      entityType: "requirements",
      metadata: { requirementCount: parsed.data.length },
    });

    return { ok: true, savedCount: parsed.data.length };
  } catch (error) {
    console.error(
      "Could not save confirmed requirements.",
      error instanceof Error ? error.name : "UnknownError",
    );
    return {
      ok: false,
      error: "Confirmed requirements could not be saved. Please try again.",
    };
  }
}

export async function runCheckAction(): Promise<RunCheckActionResult> {
  try {
    const { db } = await import("@/lib/db");
    const {
      applicationSettings,
      checkResults,
      documents,
      facts,
      requirements,
    } = await import("@/lib/db/schema");
    const [requirementRows, factRows, documentRows, settingsRows, savedResults] =
      await Promise.all([
        db.select().from(requirements),
        db.select().from(facts),
        db.select().from(documents),
        db.select()
          .from(applicationSettings)
          .where(eq(applicationSettings.id, "default"))
          .limit(1),
        db.select().from(checkResults),
      ]);

    const parsedRequirements = RequirementSchema.array().safeParse(
      requirementRows.map((row) => ({
        id: row.id,
        label: row.label,
        type: row.type,
        mandatory: row.mandatory,
        fact_key: row.factKey,
        document_type: row.documentType,
        threshold: row.threshold,
        source_quote: row.sourceQuote,
      })),
    );
    if (!parsedRequirements.success) {
      console.error("Stored requirements failed validation.", {
        issueCount: parsedRequirements.error.issues.length,
      });
      return {
        ok: false,
        error: "Stored requirements are invalid. Review and confirm them again.",
      };
    }

    const parsedFacts = z
      .array(
        z.object({
          key: z.string(),
          value: z.string(),
          source_document: z.string(),
          expiry_date: z.string().nullable(),
          issued_date: z.string().nullable(),
          confidence: z.enum(["high", "medium", "low"]),
        }),
      )
      .safeParse(
        factRows.map((fact) => ({
          key: fact.key,
          value: fact.value,
          source_document: fact.sourceDocument,
          expiry_date: fact.expiryDate,
          issued_date: fact.issuedDate,
          confidence: fact.confidence,
        })),
      );
    if (!parsedFacts.success) {
      console.error("Stored confirmed facts failed validation.", {
        issueCount: parsedFacts.error.issues.length,
      });
      return {
        ok: false,
        error: "Stored confirmed facts are invalid and could not be checked.",
      };
    }

    const applicationDeadline = settingsRows[0]?.deadline ?? "";
    const today = new Date().toISOString().slice(0, 10);
    const calculatedResults = checkAll(
      parsedRequirements.data,
      parsedFacts.data,
      documentRows.map((document) => ({
        filename: document.filename,
        document_type: document.documentType,
      })),
      applicationDeadline,
      today,
    );
    const savedByRequirement = new Map(
      savedResults.map((result) => [result.requirementId, result]),
    );
    const results = calculatedResults.map((result) => {
      const saved = savedByRequirement.get(result.requirement_id);
      return saved?.manualOverride
        ? {
            ...result,
            status: saved.status,
            reason: saved.reason,
            fact_key: saved.factKey,
          }
        : result;
    });

    for (const result of results) {
      if (!CheckResultSchema.safeParse(result).success) {
        return {
          ok: false,
          error: "A check result could not be validated. Please try again.",
        };
      }
    }

    if (results.length > 0) {
      await db
        .insert(checkResults)
        .values(
          results.map((result) => ({
            requirementId: result.requirement_id,
            status: result.status,
            reason: result.reason,
            factKey: result.fact_key,
            mandatory: result.mandatory,
            manualOverride:
              savedByRequirement.get(result.requirement_id)?.manualOverride ??
              false,
          })),
        )
        .onConflictDoUpdate({
          target: checkResults.requirementId,
          set: {
            status: sql`excluded.status`,
            reason: sql`excluded.reason`,
            factKey: sql`excluded.fact_key`,
            mandatory: sql`excluded.mandatory`,
            manualOverride: sql`excluded.manual_override`,
            updatedAt: new Date(),
          },
        });
      await db
        .delete(checkResults)
        .where(
          notInArray(
            checkResults.requirementId,
            results.map((result) => result.requirement_id),
          ),
        );
    } else {
      await db.delete(checkResults);
    }

    const summary = summarize(results, parsedRequirements.data);
    const { auditLog } = await import("@/lib/db/schema");
    await db.insert(auditLog).values({
      action: "requirements_checked",
      entityType: "check_results",
      metadata: {
        total: summary.total,
        met: summary.met,
        missing: summary.missing,
        expired: summary.expired,
        unclear: summary.unclear,
      },
    });

    return {
      ok: true,
      requirements: parsedRequirements.data,
      results,
      summary,
    };
  } catch (error) {
    console.error(
      "Could not run deterministic requirement checks.",
      error instanceof Error ? error.name : "UnknownError",
    );
    return {
      ok: false,
      error: "The requirements could not be checked. Please try again.",
    };
  }
}

const ManualOverrideSchema = z.object({
  requirementId: z.string().min(1).max(255),
  status: z.enum(["met", "missing", "expired", "unclear"]),
  reason: z.string().trim().min(1).max(500),
});

export async function overrideCheckResultAction(
  requirementId: string,
  status: CheckResult["status"],
  reason: string,
): Promise<{ ok: true; result: CheckResult } | { ok: false; error: string }> {
  try {
    const parsed = ManualOverrideSchema.safeParse({
      requirementId,
      status,
      reason,
    });
    if (!parsed.success) {
      return { ok: false, error: "Enter a valid status and reason." };
    }

    const { db } = await import("@/lib/db");
    const { auditLog, checkResults, requirements } =
      await import("@/lib/db/schema");
    const [current] = await db
      .select()
      .from(checkResults)
      .where(eq(checkResults.requirementId, parsed.data.requirementId))
      .limit(1);
    if (!current || current.status !== "unclear") {
      return {
        ok: false,
        error: "Only an unclear result can be manually resolved.",
      };
    }

    await db
      .update(checkResults)
      .set({
        status: parsed.data.status,
        reason: parsed.data.reason,
        manualOverride: true,
        updatedAt: new Date(),
      })
      .where(eq(checkResults.requirementId, parsed.data.requirementId));
    await db.insert(auditLog).values({
      action: "requirement_check_overridden",
      entityType: "check_result",
      entityId: parsed.data.requirementId,
      metadata: { status: parsed.data.status },
    });

    const [requirement] = await db
      .select({ mandatory: requirements.mandatory })
      .from(requirements)
      .where(eq(requirements.id, parsed.data.requirementId))
      .limit(1);
    const result = CheckResultSchema.parse({
      requirement_id: current.requirementId,
      status: parsed.data.status,
      reason: parsed.data.reason,
      fact_key: current.factKey,
      mandatory: requirement?.mandatory ?? current.mandatory,
    });
    return { ok: true, result };
  } catch (error) {
    console.error(
      "Could not save manual requirement override.",
      error instanceof Error ? error.name : "UnknownError",
    );
    return {
      ok: false,
      error: "The manual resolution could not be saved. Please try again.",
    };
  }
}
