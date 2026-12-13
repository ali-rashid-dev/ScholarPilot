"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { format, parseISO } from "date-fns";
import { CalendarDays, Check, LoaderCircle } from "lucide-react";
import {
  buildPlanAction,
  setPlanTaskDoneAction,
  updatePlanTaskLeadTimeAction,
} from "@/app/actions/buildPlan";
import { generateDraft } from "@/app/actions/drafts";
import { exportIcs } from "@/lib/ics";
import { summarizePlan } from "@/lib/planner";
import { StatusBadge } from "@/components/status-badge";
import type { Plan, Task } from "@/lib/schemas";
import type { PlanSummary } from "@/lib/planner";

type PlanState = {
  plan: Plan;
  summary: PlanSummary;
  completedTaskIds: string[];
};

function formatPlanDate(value: string): string {
  return format(parseISO(value), "MMM d, yyyy");
}

export function PlannerTimeline() {
  const [data, setData] = useState<PlanState | null>(null);
  const [leadDrafts, setLeadDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const [draftingTaskId, setDraftingTaskId] = useState<string | null>(null);

  const refresh = useCallback(() => {
    setError("");
    startTransition(async () => {
      const response = await buildPlanAction();
      if (!response.ok) {
        setData(null);
        setError(response.error);
        return;
      }
      setData(response);
      window.dispatchEvent(
        new CustomEvent("scholarpilot:plan-updated", {
          detail: { deadline: response.plan.deadline },
        }),
      );
      window.dispatchEvent(
        new CustomEvent("scholarpilot:dashboard-state", {
          detail: {
            hasData: true,
            timelineCount: response.plan.tasks.length,
          },
        }),
      );
      setLeadDrafts(
        Object.fromEntries(
          response.plan.tasks.map((task) => [task.id, String(task.lead_days)]),
        ),
      );
    });
  }, []);

  useEffect(() => {
    const initialLoad = window.setTimeout(refresh, 0);
    window.addEventListener("scholarpilot:checks-updated", refresh);
    return () => {
      window.clearTimeout(initialLoad);
      window.removeEventListener("scholarpilot:checks-updated", refresh);
    };
  }, [refresh]);

  function updateLeadTime(task: Task) {
    const rawValue = leadDrafts[task.id] ?? String(task.lead_days);
    if (!/^\d+$/.test(rawValue) || Number(rawValue) > 3650) {
      setLeadDrafts((current) => ({ ...current, [task.id]: String(task.lead_days) }));
      setError("Enter a whole-number estimate from 0 to 3650 days.");
      return;
    }

    setError("");
    startTransition(async () => {
      const response = await updatePlanTaskLeadTimeAction(
        task.id,
        Number(rawValue),
      );
      if (!response.ok) {
        setError(response.error);
        return;
      }
      setData(response);
      window.dispatchEvent(
        new CustomEvent("scholarpilot:plan-updated", {
          detail: { deadline: response.plan.deadline },
        }),
      );
      setLeadDrafts(
        Object.fromEntries(
          response.plan.tasks.map((item) => [item.id, String(item.lead_days)]),
        ),
      );
    });
  }

  function toggleDone(taskId: string, completed: boolean) {
    setData((current) => {
      if (!current) return current;
      const completedTaskIds = completed
        ? [...new Set([...current.completedTaskIds, taskId])]
        : current.completedTaskIds.filter((id) => id !== taskId);
      return {
        ...current,
        completedTaskIds,
        summary: summarizePlan(current.plan, completedTaskIds),
      };
    });
    startTransition(async () => {
      const response = await setPlanTaskDoneAction(taskId, completed);
      if (!response.ok) {
        setError(response.error);
        refresh();
      }
    });
  }

  function createTaskDraft(task: Task) {
    const type = /recommendation|reference letter/i.test(
      `${task.title} ${task.action_hint}`,
    )
      ? "recommender_email"
      : "document_request";
    setError("");
    setDraftingTaskId(task.id);
    startTransition(async () => {
      try {
        const response = await generateDraft({
          task_id: task.id,
          requirement_id: task.requirement_id,
          type,
        });
        if (!response.ok) {
          setError(response.error);
          return;
        }
        window.dispatchEvent(new Event("scholarpilot:drafts-updated"));
      } catch {
        setError("The draft could not be prepared. Please try again.");
      } finally {
        setDraftingTaskId(null);
      }
    });
  }

  function downloadCalendar() {
    if (!data) return;
    const contents = exportIcs(data.plan, "Scholarship application");
    const file = new Blob([contents], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(file);
    const link = window.document.createElement("a");
    link.href = url;
    link.download = "scholarpilot-deadline-plan.ics";
    link.click();
    URL.revokeObjectURL(url);
  }

  const tasks = data?.plan.tasks ?? [];
  const completedIds = new Set(data?.completedTaskIds ?? []);
  const impossibleTasks = tasks.filter(
    (task) => task.status === "impossible" && !completedIds.has(task.id),
  );
  const timelineTasks = tasks.filter(
    (task) => task.status !== "impossible" || completedIds.has(task.id),
  );

  function renderTaskCard(task: Task) {
    const isDone = data?.completedTaskIds.includes(task.id) ?? false;
    const canDraft =
      /recommendation|reference letter|transcript|degree certificate|document/i.test(
        `${task.title} ${task.action_hint}`,
      );

    return (
      <article key={task.id} className="timeline-task relative flex gap-3 pb-5 last:pb-0">
        <span
          className={`timeline-status-dot ${
            isDone || task.status === "on_track"
              ? "timeline-dot-met"
              : task.status === "impossible"
                ? "timeline-dot-impossible"
                : "timeline-dot-tight"
          }`}
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <label className="flex items-start gap-2 text-xs font-medium text-slate-800">
              <input
                type="checkbox"
                checked={isDone}
                onChange={(event) => toggleDone(task.id, event.target.checked)}
                disabled={pending}
                className="mt-0.5 size-3.5 accent-indigo-600"
                aria-label={`Mark ${task.title} ${isDone ? "not done" : "done"}`}
              />
              <span className={isDone ? "text-slate-400 line-through" : ""}>
                {task.title}
              </span>
            </label>
            <StatusBadge
              status={isDone ? "done" : task.status}
              label={isDone ? "Done" : task.status.replace("_", " ")}
            />
          </div>
          <p className="mt-1 text-[10px] font-medium text-indigo-700">
            Start by {formatPlanDate(task.start_by)} · complete by{" "}
            {formatPlanDate(task.due_by)}
          </p>
          <p className="mt-1 text-[10px] text-slate-600">
            {isDone ? "Marked complete." : task.reason}
          </p>
          {!isDone && (
            <p className="mt-1 text-[10px] text-slate-500">{task.action_hint}</p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
            <label htmlFor={`lead-${task.id}`}>Lead time estimate:</label>
            <input
              id={`lead-${task.id}`}
              type="number"
              min={0}
              max={3650}
              step={1}
              value={leadDrafts[task.id] ?? task.lead_days}
              onChange={(event) =>
                setLeadDrafts((current) => ({
                  ...current,
                  [task.id]: event.target.value,
                }))
              }
              onBlur={() => updateLeadTime(task)}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
              disabled={pending}
              className="w-16 rounded border border-slate-200 px-1.5 py-1 text-xs text-slate-700"
            />
            <span>days (estimate)</span>
            {task.priority === "optional" && (
              <span className="rounded bg-slate-100 px-1.5 py-0.5">optional</span>
            )}
          </div>
          {canDraft && task.requirement_id && (
            <button
              type="button"
              onClick={() => createTaskDraft(task)}
              disabled={pending}
              className="mt-2 rounded border border-indigo-200 px-2 py-1 text-[10px] font-medium text-indigo-700 disabled:opacity-50"
            >
              {draftingTaskId === task.id ? "Preparing draft..." : "Draft message"}
            </button>
          )}
        </div>
      </article>
    );
  }

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="deadline-plan-header flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-slate-900">
            Deadline plan
          </h2>
          {data && (
            <p className="mt-1 text-[10px] text-slate-500">
              Deadline: {formatPlanDate(data.plan.deadline)}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={downloadCalendar}
          disabled={!data || pending}
          className="deadline-plan-download inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-2 text-[10px] font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-500 disabled:opacity-100"
        >
          <CalendarDays className="size-3.5" />
          Download calendar (.ics)
        </button>
      </div>

      <div className="px-5 pb-5 pt-4">
        {data && (
          <div className="mb-4 flex items-center justify-between gap-2 rounded-lg bg-slate-50 p-3">
            <p className="text-xs font-medium text-slate-700">
              {data.summary.total} tasks, {data.summary.impossible} impossible,{" "}
              {data.summary.tight} tight, {data.summary.on_track} on track
            </p>
            <span
              className={`text-[10px] font-semibold ${
                data.summary.can_submit_on_time ? "text-emerald-700" : "text-rose-700"
              }`}
            >
              {data.summary.can_submit_on_time
                ? "Usual lead times fit"
                : "Some tasks are very unlikely"}
            </span>
          </div>
        )}

        {error && (
          <p role="alert" className="mb-4 rounded-lg bg-rose-50 p-3 text-xs text-rose-800">
            {error}
          </p>
        )}

        {impossibleTasks.length > 0 && data && (
          <div className="impossible-task-banner mb-5 rounded-lg border p-3.5">
            <p className="text-xs font-semibold text-rose-800">
              {data.summary.headline}
            </p>
            <div className="mt-3 space-y-3">
              {impossibleTasks.map(renderTaskCard)}
            </div>
          </div>
        )}

        {data ? (
          <div className="relative space-y-0">
            {timelineTasks.length > 1 && (
              <div className="absolute left-[5px] top-3 h-[calc(100%-1rem)] w-px bg-slate-200" />
            )}
            {timelineTasks.map(renderTaskCard)}
            {tasks.length === 0 && (
              <p className="text-xs text-slate-500">
                No requirements need follow-up. Review and submit manually before the deadline.
              </p>
            )}
            <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-4 text-[10px] text-slate-500">
              <Check className="size-3.5 text-indigo-600" />
              Lead times are estimates; adjust them to match your circumstances.
            </div>
            <p className="mt-2 text-[10px] text-slate-400">
              ScholarPilot never submits for you.
            </p>
          </div>
        ) : (
          <div className="py-5 text-center">
            {pending ? (
              <LoaderCircle className="mx-auto size-5 animate-spin text-indigo-600" />
            ) : (
              <p className="text-xs text-slate-500">
                Confirm requirements, set a deadline, and run the checker to build your plan.
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
