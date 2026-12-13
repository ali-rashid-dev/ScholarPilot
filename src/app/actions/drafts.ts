"use server";

import { randomUUID } from "node:crypto";
import { desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import {
  draftDocumentRequest as generateDocumentRequest,
  draftRecommenderEmail as generateRecommenderEmail,
  draftSopOutline as generateSopOutline,
  type DraftContent,
  type DraftGenerationInput,
} from "@/lib/ai/draft";
import {
  approveDraft as approveTransition,
  editDraft as editTransition,
  regenerateDraft as regenerateTransition,
  rejectDraft as rejectTransition,
} from "@/lib/approval";
import { DraftSchema, type Draft } from "@/lib/schemas";

const DraftRequestSchema = z.object({
  task_id: z.string().min(1).max(1024).nullable(),
  requirement_id: z.string().min(1).max(255).nullable().optional(),
  type: DraftSchema.shape.type,
});
const DraftIdSchema = z.string().uuid();
const DraftStateSchema = z.object({
  id: DraftIdSchema,
  version: z.number().int().positive(),
  status: DraftSchema.shape.status,
});
const EditSchema = DraftStateSchema.extend({
  subject: z.string().max(5000).nullable(),
  body: z.string().min(1).max(50_000),
});

export type DraftActionResult =
  | { ok: true; draft: Draft }
  | { ok: false; error: string };

export type DraftListResult =
  | {
      ok: true;
      drafts: Draft[];
      sentDraftKeys: string[];
      counts: { pending: number; approved: number; rejected: number };
    }
  | { ok: false; error: string };

function fromRow(row: {
  id: string;
  type: string;
  taskId: string | null;
  requirementId: string | null;
  subject: string | null;
  body: string;
  placeholders: string[];
  status: string;
  version: number;
  createdAt: Date;
  decidedAt: Date | null;
}): Draft {
  return DraftSchema.parse({
    id: row.id,
    type: row.type,
    task_id: row.taskId,
    requirement_id: row.requirementId,
    subject: row.subject,
    body: row.body,
    placeholders: row.placeholders,
    status: row.status,
    version: row.version,
    created_at: row.createdAt.toISOString(),
    decided_at: row.decidedAt?.toISOString() ?? null,
  });
}

async function loadDraftContext(input: z.infer<typeof DraftRequestSchema>) {
  const { db } = await import("@/lib/db");
  const { applicationSettings, facts, plannedTasks, requirements } =
    await import("@/lib/db/schema");

  const [settingsRows, taskRows] = await Promise.all([
    db.select().from(applicationSettings).where(eq(applicationSettings.id, "default")).limit(1),
    input.task_id
      ? db
          .select()
          .from(plannedTasks)
          .where(eq(plannedTasks.id, input.task_id))
          .limit(1)
      : Promise.resolve([]),
  ]);
  if (input.task_id && !taskRows[0]) {
    throw new Error("That plan task is no longer available.");
  }
  const task = taskRows[0];
  const requirementId = input.requirement_id ?? task?.requirementId ?? null;
  if (
    task &&
    input.requirement_id &&
    task.requirementId !== input.requirement_id
  ) {
    throw new Error("The selected requirement does not match that plan task.");
  }
  if (!requirementId) throw new Error("Choose a requirement for this draft.");

  const [requirement] = await db
    .select()
    .from(requirements)
    .where(eq(requirements.id, requirementId))
    .limit(1);
  if (!requirement) throw new Error("That requirement is no longer available.");

  const isRecommendation =
    requirement.documentType === "recommendation_letter" ||
    /recommendation|reference letter/i.test(
      `${requirement.id} ${requirement.label} ${requirement.sourceQuote}`,
    );
  const isStatement =
    /statement of purpose|\bsop\b|\bessay\b|personal statement/i.test(
      `${requirement.id} ${requirement.label} ${requirement.sourceQuote}`,
    );
  if (input.type === "recommender_email" && !isRecommendation) {
    throw new Error("Choose a recommendation-letter requirement for this draft.");
  }
  if (input.type === "sop_outline" && !isStatement) {
    throw new Error("Choose an essay or statement-of-purpose requirement.");
  }
  if (input.type === "document_request" && requirement.type !== "document") {
    throw new Error("Document requests need a document requirement.");
  }

  const relevantFactKeys =
    input.type === "sop_outline"
      ? ["full_name", "degree_name", "institution", "graduation_date"]
      : ["full_name"];
  const studentFactRows = await db
    .select({ key: facts.key, value: facts.value })
    .from(facts)
    .where(inArray(facts.key, relevantFactKeys))
    .orderBy(desc(facts.createdAt));
  const student_facts: DraftGenerationInput["student_facts"] = {};
  for (const fact of studentFactRows) {
    if (relevantFactKeys.includes(fact.key) && !(fact.key in student_facts)) {
      student_facts[fact.key as keyof typeof student_facts] = fact.value;
    }
  }

  const settings = settingsRows[0];
  const deadline = settings?.deadline ?? "not specified";
  const taskDueBy = task?.dueBy ?? deadline;
  const generationInput: DraftGenerationInput = {
    program_name: settings?.programName?.trim() || "the scholarship program",
    deadline,
    task_due_by: taskDueBy,
    requirement: {
      label: requirement.label,
      source_quote: requirement.sourceQuote,
    },
    student_facts,
  };
  return { generationInput, taskId: task?.id ?? null, requirementId, taskDueBy };
}

function contentFor(
  type: Draft["type"],
  input: DraftGenerationInput,
): Promise<DraftContent> {
  if (type === "recommender_email") return generateRecommenderEmail(input);
  if (type === "document_request") return generateDocumentRequest(input);
  return generateSopOutline(input);
}

function failureMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export async function generateDraft(
  request: unknown,
): Promise<DraftActionResult> {
  const parsed = DraftRequestSchema.safeParse(request);
  if (!parsed.success) return { ok: false, error: "Choose a valid draft type and task." };

  try {
    const context = await loadDraftContext(parsed.data);
    const content = await contentFor(parsed.data.type, context.generationInput);
    const now = new Date().toISOString();
    const draft: Draft = {
      id: randomUUID(),
      type: parsed.data.type,
      task_id: context.taskId,
      requirement_id: context.requirementId,
      subject: content.subject,
      body: content.body,
      placeholders: content.placeholders,
      status: "pending",
      version: 1,
      created_at: now,
      decided_at: null,
    };
    const { logDraftEvent } = await import("@/lib/audit");
    const saved = await logDraftEvent({
      timestamp: now,
      actor: "agent",
      action: "draft_generated",
      entity_type: "draft",
      entity_id: draft.id,
      summary: `Draft ${draft.type} v${draft.version} generated`,
    }, { kind: "insert", draft });
    if (!saved) {
      throw new Error("The draft could not be saved with its audit event.");
    }
    return { ok: true, draft };
  } catch (error) {
    console.error(
      "Could not generate and save draft.",
      error instanceof Error ? error.name : "UnknownError",
    );
    return {
      ok: false,
      error: failureMessage(error, "The draft could not be generated. Please try again."),
    };
  }
}

async function loadExistingDraft(
  id: string,
  version: number,
  status: Draft["status"],
): Promise<Draft> {
  const { db } = await import("@/lib/db");
  const { drafts } = await import("@/lib/db/schema");
  const [row] = await db.select().from(drafts).where(eq(drafts.id, id)).limit(1);
  if (!row) throw new Error("That draft is no longer available.");
  const draft = fromRow(row);
  if (draft.version !== version || draft.status !== status) {
    throw new Error("The draft changed while you were reviewing it. Refresh and try again.");
  }
  return draft;
}

async function persistTransition(
  previous: Draft,
  next: Draft,
  event: {
    timestamp: string;
    actor: "agent" | "human";
    action: string;
    entity_type: "draft";
    entity_id: string;
    summary: string;
  },
): Promise<DraftActionResult> {
  const { logDraftEvent } = await import("@/lib/audit");
  const saved = await logDraftEvent(event, {
    kind: "update",
    previous,
    next,
  });
  if (!saved) {
    return {
      ok: false,
      error: "The draft changed while you were reviewing it. Refresh and try again.",
    };
  }
  return { ok: true, draft: next };
}

async function transitionAction(
  input: unknown,
  transition: (draft: Draft, now: string) =>
    | { ok: true; draft: Draft; event: Parameters<typeof persistTransition>[2] }
    | { ok: false; error: string },
): Promise<DraftActionResult> {
  const parsed = DraftStateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose a valid draft version." };
  try {
    const current = await loadExistingDraft(
      parsed.data.id,
      parsed.data.version,
      parsed.data.status,
    );
    const now = new Date().toISOString();
    const result = transition(current, now);
    if (!result.ok) return result;
    return await persistTransition(current, result.draft, result.event);
  } catch (error) {
    console.error(
      "Could not update draft status.",
      error instanceof Error ? error.name : "UnknownError",
    );
    return {
      ok: false,
      error: failureMessage(error, "The draft could not be updated. Please try again."),
    };
  }
}

export async function approveDraft(input: unknown): Promise<DraftActionResult> {
  return transitionAction(input, approveTransition);
}

export async function rejectDraft(input: unknown): Promise<DraftActionResult> {
  return transitionAction(input, rejectTransition);
}

export async function editDraft(input: unknown): Promise<DraftActionResult> {
  const parsed = EditSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Enter a valid subject and draft body." };
  try {
    const current = await loadExistingDraft(
      parsed.data.id,
      parsed.data.version,
      parsed.data.status,
    );
    const now = new Date().toISOString();
    const result = editTransition(
      current,
      parsed.data.body,
      parsed.data.subject,
      now,
    );
    if (!result.ok) return result;
    return await persistTransition(current, result.draft, result.event);
  } catch (error) {
    console.error(
      "Could not save edited draft.",
      error instanceof Error ? error.name : "UnknownError",
    );
    return {
      ok: false,
      error: failureMessage(error, "The edited draft could not be saved."),
    };
  }
}

export async function regenerateDraft(input: unknown): Promise<DraftActionResult> {
  const parsed = DraftStateSchema.safeParse(input);
  if (!parsed.success || parsed.data?.status !== "rejected") {
    return { ok: false, error: "Choose a rejected draft version." };
  }
  try {
    const current = await loadExistingDraft(
      parsed.data.id,
      parsed.data.version,
      parsed.data.status,
    );
    if (current.status !== "rejected") {
      return { ok: false, error: "Only rejected drafts can be regenerated." };
    }
    const context = await loadDraftContext({
      task_id: current.task_id,
      requirement_id: current.requirement_id,
      type: current.type,
    });
    const content = await contentFor(current.type, context.generationInput);
    const now = new Date().toISOString();
    const result = regenerateTransition(
      current,
      content.body,
      content.subject,
      now,
    );
    if (!result.ok) return result;
    return await persistTransition(current, result.draft, result.event);
  } catch (error) {
    console.error(
      "Could not regenerate draft.",
      error instanceof Error ? error.name : "UnknownError",
    );
    return {
      ok: false,
      error: failureMessage(error, "The draft could not be regenerated."),
    };
  }
}

export async function markDraftSent(input: unknown): Promise<DraftActionResult> {
  const parsed = DraftStateSchema.safeParse(input);
  if (!parsed.success || parsed.data?.status !== "approved") {
    return { ok: false, error: "Choose an approved draft version." };
  }
  try {
    const draft = await loadExistingDraft(
      parsed.data.id,
      parsed.data.version,
      parsed.data.status,
    );
    if (draft.status !== "approved") {
      return { ok: false, error: "Only an approved draft can be marked as sent." };
    }
    const timestamp = new Date().toISOString();
    const { logDraftEvent } = await import("@/lib/audit");
    const saved = await logDraftEvent({
      timestamp,
      actor: "human",
      action: "draft_marked_sent",
      entity_type: "draft",
      entity_id: draft.id,
      summary: `Draft ${draft.type} v${draft.version} marked as sent by human`,
    }, { kind: "check", expected: draft });
    if (!saved) {
      return {
        ok: false,
        error: "The draft changed while recording its sent status. Refresh and try again.",
      };
    }
    return { ok: true, draft };
  } catch (error) {
    console.error(
      "Could not record draft as sent.",
      error instanceof Error ? error.name : "UnknownError",
    );
    return {
      ok: false,
      error: failureMessage(error, "The draft could not be marked as sent."),
    };
  }
}

export async function listDraftsAction(): Promise<DraftListResult> {
  try {
    const { db } = await import("@/lib/db");
    const { auditLog, drafts } = await import("@/lib/db/schema");
    const [rows, draftEvents] = await Promise.all([
      db.select().from(drafts).orderBy(desc(drafts.createdAt)),
      db
        .select({
          entityId: auditLog.entityId,
          action: auditLog.action,
          summary: auditLog.summary,
        })
        .from(auditLog)
        .where(eq(auditLog.entityType, "draft"))
        .orderBy(desc(auditLog.seq)),
    ]);
    const parsedDrafts = rows.map(fromRow);
    const sentVersions = new Map<string, Set<number>>();
    for (const event of draftEvents) {
      if (event.action !== "draft_marked_sent" || !event.entityId) continue;
      const version = /^Draft \S+ v(\d+) marked as sent by human$/.exec(
        event.summary,
      )?.[1];
      if (!version) continue;
      const versions = sentVersions.get(event.entityId) ?? new Set<number>();
      versions.add(Number(version));
      sentVersions.set(event.entityId, versions);
    }
    const sentDraftKeys = parsedDrafts
      .filter((draft) => sentVersions.get(draft.id)?.has(draft.version))
      .map((draft) => `${draft.id}:${draft.version}`);
    return {
      ok: true,
      drafts: parsedDrafts,
      sentDraftKeys,
      counts: {
        pending: parsedDrafts.filter((draft) => draft.status === "pending").length,
        approved: parsedDrafts.filter((draft) => draft.status === "approved").length,
        rejected: parsedDrafts.filter((draft) => draft.status === "rejected").length,
      },
    };
  } catch (error) {
    console.error(
      "Could not load drafts.",
      error instanceof Error ? error.name : "UnknownError",
    );
    return { ok: false, error: "Drafts could not be loaded. Please try again." };
  }
}
