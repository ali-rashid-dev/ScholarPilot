"use server";

import { z } from "zod";
import { and, eq, exists, notInArray, sql } from "drizzle-orm";
import { buildPlan, summarizePlan, type PlanSummary } from "@/lib/planner";
import {
  CheckResultSchema,
  PlanSchema,
  RequirementSchema,
  isoDateStringSchema,
  type Plan,
} from "@/lib/schemas";

type PlanActionResult =
  | {
      ok: true;
      plan: Plan;
      summary: PlanSummary;
      completedTaskIds: string[];
    }
  | { ok: false; error: string };

const taskIdSchema = z.string().min(1).max(1024);
const leadDaysSchema = z.number().int().min(0).max(3650);

async function loadAndSavePlan(
  leadTimeChange?: { taskId: string; leadDays: number },
): Promise<PlanActionResult> {
  try {
    const { db } = await import("@/lib/db");
    const {
      applicationSettings,
      checkResults,
      plannedTasks,
      requirements,
    } = await import("@/lib/db/schema");

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const [requirementRows, resultRows, settingsRows, savedTasks] =
        await Promise.all([
          db.select().from(requirements),
          db.select().from(checkResults),
          db
            .select()
            .from(applicationSettings)
            .where(eq(applicationSettings.id, "default"))
            .limit(1),
          db.select().from(plannedTasks),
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
      if (!parsedRequirements.success || parsedRequirements.data.length === 0) {
        return {
          ok: false,
          error: "Confirm at least one valid requirement before building a plan.",
        };
      }

      const parsedResults = CheckResultSchema.array().safeParse(
        resultRows.map((row) => ({
          requirement_id: row.requirementId,
          status: row.status,
          reason: row.reason,
          fact_key: row.factKey,
          mandatory: row.mandatory,
        })),
      );
      if (
        !parsedResults.success ||
        parsedRequirements.data.some(
          (requirement) =>
            !parsedResults.data.some(
              (result) => result.requirement_id === requirement.id,
            ),
        )
      ) {
        return {
          ok: false,
          error: "Run the requirements checker before building the deadline plan.",
        };
      }

      const settings = settingsRows[0];
      const deadline = settings?.deadline ?? null;
      if (!settings || !deadline || !isoDateStringSchema.safeParse(deadline).success) {
        return {
          ok: false,
          error: "Set a valid application deadline before building a plan.",
        };
      }

      // Deadlines are date-only UTC values, so derive today's ISO date in UTC too.
      const today = new Date().toISOString().slice(0, 10);
      const leadOverrides: Record<string, number> = Object.fromEntries(
        savedTasks.map((task) => [task.id, task.leadDays]),
      );
      if (leadTimeChange) {
        if (!savedTasks.some((task) => task.id === leadTimeChange.taskId)) {
          return { ok: false, error: "That planned task is no longer available." };
        }
        leadOverrides[leadTimeChange.taskId] = leadTimeChange.leadDays;
      }

      const plan = buildPlan(
        parsedRequirements.data,
        parsedResults.data,
        deadline,
        today,
        leadOverrides,
      );
      const parsedPlan = PlanSchema.safeParse(plan);
      if (!parsedPlan.success) {
        console.error("Generated plan failed validation.", {
          issueCount: parsedPlan.error.issues.length,
        });
        return {
          ok: false,
          error: "A generated task was invalid, so the plan could not be saved.",
        };
      }

      const completedById = new Map(
        savedTasks.map((task) => [task.id, task.completed]),
      );
      const completedTaskIds = plan.tasks
        .filter((task) => completedById.get(task.id))
        .map((task) => task.id);
      const summary = summarizePlan(plan, completedTaskIds);
      const revision = crypto.randomUUID();
      const taskIds = parsedPlan.data.tasks.map((task) => task.id);
      const revisionIsCurrent = exists(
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

      const replaceTasks = parsedPlan.data.tasks.map((task) =>
        db
          .insert(plannedTasks)
          .select(
            db
              .select({
                id: sql<string>`${task.id}`.as("id"),
                requirementId: sql<string | null>`${task.requirement_id}`.as(
                  "requirementId",
                ),
                title: sql<string>`${task.title}`.as("title"),
                startBy: sql<string>`${task.start_by}::date`.as("startBy"),
                dueBy: sql<string>`${task.due_by}::date`.as("dueBy"),
                leadDays: sql<number>`${task.lead_days}::integer`.as("leadDays"),
                status: sql<"on_track" | "tight" | "impossible">`${task.status}`.as(
                  "status",
                ),
                priority: sql<"mandatory" | "optional">`${task.priority}`.as(
                  "priority",
                ),
                dependsOn: (
                  task.depends_on.length === 0
                    ? sql`ARRAY[]::text[]`
                    : sql`ARRAY[${sql.join(
                        task.depends_on.map((dependency) => sql`${dependency}`),
                        sql`, `,
                      )}]::text[]`
                ).as("dependsOn"),
                reason: sql<string>`${task.reason}`.as("reason"),
                actionHint: sql<string>`${task.action_hint}`.as("actionHint"),
                completed: sql<boolean>`${completedById.get(task.id) ?? false}::boolean`.as(
                  "completed",
                ),
                createdAt: sql<Date>`now()`.as("createdAt"),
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
            target: plannedTasks.id,
            set: {
              requirementId: sql`excluded.requirement_id`,
              title: sql`excluded.title`,
              startBy: sql`excluded.start_by`,
              dueBy: sql`excluded.due_by`,
              leadDays: sql`excluded.lead_days`,
              status: sql`excluded.status`,
              priority: sql`excluded.priority`,
              dependsOn: sql`excluded.depends_on`,
              reason: sql`excluded.reason`,
              actionHint: sql`excluded.action_hint`,
              updatedAt: sql`excluded.updated_at`,
            },
          }),
      );
      const pruneTasks = db
        .delete(plannedTasks)
        .where(
          taskIds.length > 0
            ? and(notInArray(plannedTasks.id, taskIds), revisionIsCurrent)
            : revisionIsCurrent,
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
        ...replaceTasks,
        pruneTasks,
      ]);

      if (batchResults[0].length === 0) continue;

      try {
        const { logEvent } = await import("@/lib/audit");
        await logEvent({
          timestamp: new Date().toISOString(),
          actor: "agent",
          action: leadTimeChange ? "plan_lead_time_updated" : "deadline_plan_built",
          entity_type: "deadline_plan",
          entity_id: null,
          summary: `Plan built: ${summary.total} tasks, ${summary.impossible} impossible, ${summary.tight} tight, ${summary.on_track} on track`,
        });
      } catch (error) {
        console.error(
          "Plan saved, but its audit record could not be written.",
          error instanceof Error ? error.name : "UnknownError",
        );
      }

      return { ok: true, plan, summary, completedTaskIds };
    }

    return {
      ok: false,
      error: "The plan changed while it was being saved. Please try again.",
    };
  } catch (error) {
    console.error(
      "Could not build and save the deadline plan.",
      error instanceof Error ? error.name : "UnknownError",
    );
    return {
      ok: false,
      error: "The deadline plan could not be built. Please try again.",
    };
  }
}

export async function buildPlanAction(): Promise<PlanActionResult> {
  return loadAndSavePlan();
}

export async function updatePlanTaskLeadTimeAction(
  taskId: string,
  leadDays: number,
): Promise<PlanActionResult> {
  const parsedTaskId = taskIdSchema.safeParse(taskId);
  const parsedLeadDays = leadDaysSchema.safeParse(leadDays);
  if (!parsedTaskId.success || !parsedLeadDays.success) {
    return { ok: false, error: "Enter a whole-number estimate from 0 to 3650 days." };
  }
  return loadAndSavePlan({
    taskId: parsedTaskId.data,
    leadDays: parsedLeadDays.data,
  });
}

export async function setPlanTaskDoneAction(
  taskId: string,
  completed: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsedTaskId = taskIdSchema.safeParse(taskId);
  if (!parsedTaskId.success || typeof completed !== "boolean") {
    return { ok: false, error: "Choose a valid task and completion state." };
  }

  try {
    const { db } = await import("@/lib/db");
    const { applicationSettings, plannedTasks } =
      await import("@/lib/db/schema");
    const [existing] = await db
      .select({ id: plannedTasks.id })
      .from(plannedTasks)
      .where(eq(plannedTasks.id, parsedTaskId.data))
      .limit(1);
    if (!existing) {
      return { ok: false, error: "That planned task is no longer available." };
    }

    const revision = crypto.randomUUID();
    const batchResults = await db.batch([
      db
        .update(applicationSettings)
        .set({ planRevision: revision, updatedAt: new Date() })
        .where(
          and(
            eq(applicationSettings.id, "default"),
            exists(
              db
                .select({ id: plannedTasks.id })
                .from(plannedTasks)
                .where(eq(plannedTasks.id, parsedTaskId.data)),
            ),
          ),
        )
        .returning({ planRevision: applicationSettings.planRevision }),
      db
        .update(plannedTasks)
        .set({ completed, updatedAt: new Date() })
        .where(
          and(
            eq(plannedTasks.id, parsedTaskId.data),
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
        .returning({ id: plannedTasks.id }),
    ]);
    if (batchResults[0].length === 0 || batchResults[1].length === 0) {
      return { ok: false, error: "That planned task is no longer available." };
    }
    try {
      const { logEvent } = await import("@/lib/audit");
      await logEvent({
        timestamp: new Date().toISOString(),
        actor: "human",
        action: completed ? "plan_task_completed" : "plan_task_reopened",
        entity_type: "deadline_plan",
        entity_id: parsedTaskId.data,
        summary: completed ? "Plan task marked done by human" : "Plan task reopened by human",
      });
    } catch (error) {
      console.error(
        "Task state saved, but its audit record could not be written.",
        error instanceof Error ? error.name : "UnknownError",
      );
    }
    return { ok: true };
  } catch (error) {
    console.error(
      "Could not update deadline plan task completion.",
      error instanceof Error ? error.name : "UnknownError",
    );
    return { ok: false, error: "The task could not be updated. Please try again." };
  }
}
