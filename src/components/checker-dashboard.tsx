"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { CircleAlert, LoaderCircle, RotateCw } from "lucide-react";
import {
  overrideCheckResultAction,
  runCheckAction,
} from "@/app/actions/runCheck";
import { generateDraft } from "@/app/actions/drafts";
import { summarize } from "@/lib/checker";
import { StatusBadge } from "@/components/status-badge";
import type {
  CheckResult,
  Requirement,
} from "@/lib/schemas";
import type { CheckSummary } from "@/lib/checker";

type DashboardData = {
  requirements: Requirement[];
  results: CheckResult[];
  summary: CheckSummary;
};

export function CheckerDashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [draftingRequirementId, setDraftingRequirementId] = useState<string | null>(
    null,
  );

  const refresh = useCallback(() => {
    setError("");
    startTransition(async () => {
      const response = await runCheckAction();
      if (!response.ok) {
        setError(response.error);
        return;
      }
      setData({
        requirements: response.requirements,
        results: response.results,
        summary: response.summary,
      });
      window.dispatchEvent(
        new CustomEvent("scholarpilot:hero-results", {
          detail: response.results.map((result) => ({
            id: result.requirement_id,
            label:
              response.requirements.find(
                (requirement) => requirement.id === result.requirement_id,
              )?.label ?? result.requirement_id,
            status: result.status,
          })),
        }),
      );
      window.dispatchEvent(
        new CustomEvent("scholarpilot:dashboard-state", {
          detail: {
            hasData: response.requirements.length > 0,
            requirementsCount: response.requirements.length,
          },
        }),
      );
      window.dispatchEvent(new Event("scholarpilot:checks-updated"));
    });
  }, []);

  useEffect(() => {
    const initialLoad = window.setTimeout(refresh, 0);
    window.addEventListener("scholarpilot:data-updated", refresh);
    return () => {
      window.clearTimeout(initialLoad);
      window.removeEventListener("scholarpilot:data-updated", refresh);
    };
  }, [refresh]);

  function resolveRequirement(
    event: React.FormEvent<HTMLFormElement>,
    requirementId: string,
  ) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const status = formData.get("status");
    const reason = formData.get("reason");
    if (
      status !== "met" &&
      status !== "missing" &&
      status !== "expired" &&
      status !== "unclear"
    ) {
      setError("Choose a valid status for this manual resolution.");
      return;
    }
    if (typeof reason !== "string") {
      setError("Enter a reason for this manual resolution.");
      return;
    }

    setError("");
    startTransition(async () => {
      const response = await overrideCheckResultAction(
        requirementId,
        status,
        reason,
      );
      if (!response.ok) {
        setError(response.error);
        return;
      }
      setData((current) => {
        if (!current) return current;
        const results = current.results.map((result) =>
          result.requirement_id === requirementId ? response.result : result,
        );
        return {
          ...current,
          results,
          summary: summarize(results, current.requirements),
        };
      });
      window.dispatchEvent(
        new CustomEvent("scholarpilot:hero-results", {
          detail: data?.results.map((result) => ({
            id: result.requirement_id,
            status:
              result.requirement_id === requirementId
                ? response.result.status
                : result.status,
            label:
              data.requirements.find(
                (requirement) => requirement.id === result.requirement_id,
              )?.label ?? result.requirement_id,
          })) ?? [],
        }),
      );
      setResolvingId(null);
      window.dispatchEvent(new Event("scholarpilot:checks-updated"));
    });
  }

  function createSopOutline(requirement: Requirement) {
    setError("");
    setDraftingRequirementId(requirement.id);
    startTransition(async () => {
      try {
        const response = await generateDraft({
          task_id: null,
          requirement_id: requirement.id,
          type: "sop_outline",
        });
        if (!response.ok) {
          setError(response.error);
          return;
        }
        window.dispatchEvent(new Event("scholarpilot:drafts-updated"));
      } catch {
        setError("The draft could not be prepared. Please try again.");
      } finally {
        setDraftingRequirementId(null);
      }
    });
  }

  const summary = data?.summary;
  const total = summary?.total ?? 0;
  const met = summary?.met ?? 0;
  const progress = total === 0 ? 0 : Math.round((met / total) * 100);

  return (
    <div
      className="space-y-5"
      onMouseLeave={() =>
        window.dispatchEvent(
          new CustomEvent("scholarpilot:requirement-hover", { detail: null }),
        )
      }
    >
      <section
        aria-label="Application progress summary"
        className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">
              {summary
                ? `${met} of ${total} met, ${summary.missing} missing, ${summary.expired} expired, ${summary.unclear} needs your review`
                : pending
                  ? "Checking confirmed requirements..."
                  : "Requirements have not been checked yet"}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {summary?.ready
                ? total > 0
                  ? "All mandatory requirements are met."
                  : "Confirm requirements to check readiness."
                : summary
                  ? `${summary.mandatory_blocking} mandatory requirement${summary.mandatory_blocking === 1 ? "" : "s"} still need attention.`
                  : "Confirm requirements and student facts, then run the checker."}
            </p>
          </div>
          <button
            type="button"
            onClick={refresh}
            disabled={pending}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            {pending ? (
              <LoaderCircle className="size-3.5 animate-spin" />
            ) : (
              <RotateCw className="size-3.5" />
            )}
            Run check
          </button>
        </div>
        {summary && (
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-indigo-600 transition-all"
              style={{ width: `${progress}%` }}
            />
          </div>
        )}
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="text-sm font-semibold tracking-tight text-slate-900">
            Requirements
          </h2>
          {data && (
            <span className="text-xs text-slate-400">
              {data.requirements.length} total
            </span>
          )}
        </div>

        {error && (
          <p role="alert" className="m-4 rounded-lg bg-rose-50 p-3 text-xs text-rose-800">
            {error}
          </p>
        )}

        {data?.requirements.length ? (
          <div className="divide-y divide-slate-100">
            {data.requirements.map((requirement) => {
              const result = data.results.find(
                (item) => item.requirement_id === requirement.id,
              );
              if (!result) return null;
              return (
                <article
                  key={requirement.id}
                  className="requirement-check-card px-5 py-4"
                  onMouseEnter={() =>
                    window.dispatchEvent(
                      new CustomEvent("scholarpilot:requirement-hover", {
                        detail: requirement.id,
                      }),
                    )
                  }
                  onFocus={() =>
                    window.dispatchEvent(
                      new CustomEvent("scholarpilot:requirement-hover", {
                        detail: requirement.id,
                      }),
                    )
                  }
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-slate-800">
                        {requirement.label}
                        {requirement.mandatory && (
                          <span className="ml-1 text-[10px] text-slate-400">
                            mandatory
                          </span>
                        )}
                      </p>
                      <p className="mt-1 text-xs text-slate-600">{result.reason}</p>
                      {/statement of purpose|\bsop\b|\bessay\b|personal statement/i.test(
                        `${requirement.id} ${requirement.label} ${requirement.source_quote}`,
                      ) && (
                        <button
                          type="button"
                          onClick={() => createSopOutline(requirement)}
                          disabled={pending}
                          className="mt-2 rounded border border-indigo-200 px-2 py-1 text-[10px] font-medium text-indigo-700 disabled:opacity-50"
                        >
                          {draftingRequirementId === requirement.id
                            ? "Preparing outline..."
                            : "Draft SOP outline"}
                        </button>
                      )}
                    </div>
                    <StatusBadge status={result.status} />
                  </div>
                  <blockquote className="mt-2 border-l-2 border-slate-200 pl-2 text-[11px] text-slate-500">
                    {requirement.source_quote}
                  </blockquote>
                  {result.status === "unclear" && (
                    <div className="mt-3">
                      {resolvingId === requirement.id ? (
                        <form
                          onSubmit={(event) =>
                            resolveRequirement(event, requirement.id)
                          }
                          className="space-y-2 rounded-lg bg-slate-50 p-3"
                        >
                          <label className="block text-[11px] font-medium text-slate-700">
                            Confirmed status
                            <select
                              name="status"
                              defaultValue="met"
                              className="mt-1 block w-full rounded border border-slate-200 bg-white px-2 py-1.5"
                            >
                              <option value="met">Met</option>
                              <option value="missing">Missing</option>
                              <option value="expired">Expired</option>
                              <option value="unclear">Needs review</option>
                            </select>
                          </label>
                          <label className="block text-[11px] font-medium text-slate-700">
                            Reason
                            <input
                              name="reason"
                              required
                              maxLength={500}
                              defaultValue="Manually reviewed by the applicant."
                              className="mt-1 block w-full rounded border border-slate-200 bg-white px-2 py-1.5"
                            />
                          </label>
                          <div className="flex gap-2">
                            <button
                              type="submit"
                              disabled={pending}
                              className="rounded bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-60"
                            >
                              Save resolution
                            </button>
                            <button
                              type="button"
                              onClick={() => setResolvingId(null)}
                              className="rounded border border-slate-200 px-3 py-1.5 text-[11px] text-slate-600"
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setResolvingId(requirement.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-700 hover:underline"
                        >
                          <CircleAlert className="size-3" />
                          Resolve
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <p className="px-5 py-6 text-xs text-slate-500">
            {pending
              ? "Loading confirmed requirements..."
              : "Confirm extracted requirements to start checking your application."}
          </p>
        )}
      </section>
    </div>
  );
}
