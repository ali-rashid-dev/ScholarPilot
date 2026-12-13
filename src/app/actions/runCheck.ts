"use server";

import { z } from "zod";
import { and, eq, exists, notInArray, sql } from "drizzle-orm";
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
  programName = "",
): Promise<{ ok: true; savedCount: number } | { ok: false; error: string }> {
  try {
    if (serializedRequirements.length > 500_000) {
      return { ok: false, error: "The requirements submission is too large." };
    }
    if (deadline && !isoDateStringSchema.safeParse(deadline).success) {
      return { ok: false, error: "The deadline must use YYYY-MM-DD format." };
    }
    const parsedProgramName = z.string().trim().max(200).safeParse(programName);
    if (!parsedProgramName.success) {
      return { ok: false, error: "Enter a program name under 200 characters." };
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
    const {
      applicationSettings,
      checkResults,
      plannedTasks,
      requirements,
    } = await import("@/lib/db/schema");

    await db.batch([
      db.delete(requirements),
      db.delete(checkResults),
      db.delete(plannedTasks),
      db.insert(requirements).values(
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
      ),
      db
        .insert(applicationSettings)
        .values({
          id: "default",
          deadline: deadline || null,
          programName: parsedProgramName.data || null,
          planRevision: crypto.randomUUID(),
        })
        .onConflictDoUpdate({
          target: applicationSettings.id,
          set: {
            deadline: deadline || null,
            programName: parsedProgramName.data || null,
            planRevision: crypto.randomUUID(),
            updatedAt: new Date(),
          },
        }),
    ]);
    try {
      const { logEvent } = await import("@/lib/audit");
      await logEvent({
        timestamp: new Date().toISOString(),
        actor: "human",
        action: "requirements_confirmed",
        entity_type: "requirements",
        entity_id: null,
        summary: `${parsed.data.length} requirements confirmed`,
      });
    } catch (error) {
      console.error(
        "Requirements were saved, but their audit record could not be written.",
        error instanceof Error ? error.name : "UnknownError",
      );
    }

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
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const [requirementRows, factRows, documentRows, settingsRows, savedResults] =
        await Promise.all([
          db.select().from(requirements),
          db.select().from(facts),
          db.select().from(documents),
          db
            .select()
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

      const settings = settingsRows[0];
      if (!settings && parsedRequirements.data.length > 0) {
        return {
          ok: false,
          error: "Confirm the application requirements before running the checker.",
        };
      }
      const applicationDeadline = settings?.deadline ?? "";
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

      const summary = summarize(results, parsedRequirements.data);
      if (!settings) {
        await db.delete(checkResults);
        return { ok: true, requirements: parsedRequirements.data, results, summary };
      }

      const revision = crypto.randomUUID();
      const revisionGuard = exists(
        db
          .select({ id: applicationSettings.id })
          .from(applicationSettings)
          .where(
            and(
              eq(applicationSettings.id, "default"),
              eq(applicationSettings.planRevision, revision),
            ),
          ),
      );
      const writeResultStatements = results.map((result) =>
        db
          .insert(checkResults)
          .select(
            db
              .select({
                requirementId: sql<string>`${result.requirement_id}`.as(
                  "requirementId",
                ),
                status: sql<CheckResult["status"]>`${result.status}`.as("status"),
                reason: sql<string>`${result.reason}`.as("reason"),
                factKey: sql<string | null>`${result.fact_key}`.as("factKey"),
                mandatory: sql<boolean>`${result.mandatory}::boolean`.as(
                  "mandatory",
                ),
                manualOverride: sql<boolean>`${
                  savedByRequirement.get(result.requirement_id)?.manualOverride ??
                  false
                }::boolean`.as("manualOverride"),
                updatedAt: sql<Date>`now()`.as("updatedAt"),
              })
              .from(applicationSettings)
              .where(
                and(
                  eq(applicationSettings.id, "default"),
                  eq(applicationSettings.planRevision, revision),
                ),
              ),
          )
          .onConflictDoUpdate({
            target: checkResults.requirementId,
            set: {
              status: sql`excluded.status`,
              reason: sql`excluded.reason`,
              factKey: sql`excluded.fact_key`,
              mandatory: sql`excluded.mandatory`,
              manualOverride: sql`excluded.manual_override`,
              updatedAt: sql`excluded.updated_at`,
            },
          }),
      );
      const pruneResults = db
        .delete(checkResults)
        .where(
          results.length > 0
            ? and(
                notInArray(
                  checkResults.requirementId,
                  results.map((result) => result.requirement_id),
                ),
                revisionGuard,
              )
            : revisionGuard,
        );
      const batchResults = await db.batch([
        db
          .update(applicationSettings)
          .set({ planRevision: revision, updatedAt: new Date() })
          .where(
            and(
              eq(applicationSettings.id, "default"),
              eq(applicationSettings.planRevision, settings.planRevision),
            ),
          )
          .returning({ planRevision: applicationSettings.planRevision }),
        ...writeResultStatements,
        pruneResults,
      ]);
      if (batchResults[0].length === 0) continue;

      try {
        const { logEvent } = await import("@/lib/audit");
        await logEvent({
          timestamp: new Date().toISOString(),
          actor: "agent",
          action: "requirements_checked",
          entity_type: "check_results",
          entity_id: null,
          summary: `Check run: ${summary.met} met, ${summary.missing} missing, ${summary.expired} expired, ${summary.unclear} unclear`,
        });
      } catch (error) {
        console.error(
          "Checks saved, but their audit record could not be written.",
          error instanceof Error ? error.name : "UnknownError",
        );
      }

      return {
        ok: true,
        requirements: parsedRequirements.data,
        results,
        summary,
      };
    }

    return {
      ok: false,
      error: "Application data changed while checking. Please run the checker again.",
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
    const { applicationSettings, checkResults, requirements } =
      await import("@/lib/db/schema");
    const [[current], [settings], [requirement]] = await Promise.all([
      db
        .select()
        .from(checkResults)
        .where(eq(checkResults.requirementId, parsed.data.requirementId))
        .limit(1),
      db
        .select()
        .from(applicationSettings)
        .where(eq(applicationSettings.id, "default"))
        .limit(1),
      db
        .select({ mandatory: requirements.mandatory })
        .from(requirements)
        .where(eq(requirements.id, parsed.data.requirementId))
        .limit(1),
    ]);
    if (!current || current.status !== "unclear") {
      return {
        ok: false,
        error: "Only an unclear result can be manually resolved.",
      };
    }
    if (!settings) {
      return {
        ok: false,
        error: "The application settings are unavailable. Please run the checker again.",
      };
    }

    const revision = crypto.randomUUID();
    const batchResults = await db.batch([
      db
        .update(applicationSettings)
        .set({ planRevision: revision, updatedAt: new Date() })
        .where(
          and(
            eq(applicationSettings.id, "default"),
            eq(applicationSettings.planRevision, settings.planRevision),
            exists(
              db
                .select({ id: checkResults.requirementId })
                .from(checkResults)
                .where(
                  and(
                    eq(checkResults.requirementId, parsed.data.requirementId),
                    eq(checkResults.status, "unclear"),
                  ),
                ),
            ),
          ),
        )
        .returning({ planRevision: applicationSettings.planRevision }),
      db
        .update(checkResults)
        .set({
          status: parsed.data.status,
          reason: parsed.data.reason,
          manualOverride: true,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(checkResults.requirementId, parsed.data.requirementId),
            eq(checkResults.status, "unclear"),
            exists(
              db
                .select({ id: applicationSettings.id })
                .from(applicationSettings)
                .where(
                  and(
                    eq(applicationSettings.id, "default"),
                    eq(applicationSettings.planRevision, revision),
                  ),
                ),
            ),
          ),
        )
        .returning({ requirementId: checkResults.requirementId }),
    ]);
    if (batchResults[0].length === 0 || batchResults[1].length === 0) {
      return {
        ok: false,
        error: "The check result changed while it was being resolved. Please refresh.",
      };
    }
    try {
      const { logEvent } = await import("@/lib/audit");
      await logEvent({
        timestamp: new Date().toISOString(),
        actor: "human",
        action: "requirement_check_overridden",
        entity_type: "check_result",
        entity_id: parsed.data.requirementId,
        summary: `Requirement status manually set to ${parsed.data.status}`,
      });
    } catch (error) {
      console.error(
        "Check result saved, but its audit record could not be written.",
        error instanceof Error ? error.name : "UnknownError",
      );
    }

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
