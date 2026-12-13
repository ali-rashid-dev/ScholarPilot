"use server";

import { z } from "zod";
import { eq, notInArray, sql } from "drizzle-orm";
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
      auditLog,
      checkResults,
      plannedTasks,
      requirements,
    } = await import("@/lib/db/schema");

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

    const deadline = settingsRows[0]?.deadline ?? null;
    if (!deadline || !isoDateStringSchema.safeParse(deadline).success) {
      return {
        ok: false,
        error: "Set a valid application deadline before building a plan.",
      };
    }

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
    await db
      .insert(plannedTasks)
      .values(
        parsedPlan.data.tasks.map((task) => ({
          id: task.id,
          requirementId: task.requirement_id,
          title: task.title,
          startBy: task.start_by,
          dueBy: task.due_by,
          leadDays: task.lead_days,
          status: task.status,
          priority: task.priority,
          dependsOn: task.depends_on,
          reason: task.reason,
          actionHint: task.action_hint,
          completed: completedById.get(task.id) ?? false,
          updatedAt: new Date(),
        })),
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
          updatedAt: new Date(),
        },
      });
    await db
      .delete(plannedTasks)
      .where(notInArray(plannedTasks.id, parsedPlan.data.tasks.map((task) => task.id)));

    const summary = summarizePlan(plan);
    await db.insert(auditLog).values({
      action: leadTimeChange ? "plan_lead_time_updated" : "deadline_plan_built",
      entityType: "deadline_plan",
      metadata: {
        total: summary.total,
        impossible: summary.impossible,
        tight: summary.tight,
        on_track: summary.on_track,
      },
    });

    return {
      ok: true,
      plan,
      summary,
      completedTaskIds: plan.tasks
        .filter((task) => completedById.get(task.id))
        .map((task) => task.id),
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
    const { auditLog, plannedTasks } = await import("@/lib/db/schema");
    const [existing] = await db
      .select({ id: plannedTasks.id })
      .from(plannedTasks)
      .where(eq(plannedTasks.id, parsedTaskId.data))
      .limit(1);
    if (!existing) {
      return { ok: false, error: "That planned task is no longer available." };
    }

    await db
      .update(plannedTasks)
      .set({ completed, updatedAt: new Date() })
      .where(eq(plannedTasks.id, parsedTaskId.data));
    await db.insert(auditLog).values({
      action: completed ? "plan_task_completed" : "plan_task_reopened",
      entityType: "deadline_plan",
      metadata: { completed: completed ? 1 : 0 },
    });
    return { ok: true };
  } catch (error) {
    console.error(
      "Could not update deadline plan task completion.",
      error instanceof Error ? error.name : "UnknownError",
    );
    return { ok: false, error: "The task could not be updated. Please try again." };
  }
}
