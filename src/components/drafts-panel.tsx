"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import {
  approveDraft,
  editDraft,
  listDraftsAction,
  markDraftSent,
  regenerateDraft,
  rejectDraft,
  type DraftListResult,
} from "@/app/actions/drafts";
import { buildMailto, detectPlaceholders } from "@/lib/approval";
import type { Draft } from "@/lib/schemas";

const statusClass: Record<Draft["status"], string> = {
  pending: "bg-amber-50 text-amber-800",
  approved: "bg-emerald-50 text-emerald-700",
  rejected: "bg-slate-100 text-slate-600",
};
type DraftCounts = { pending: number; approved: number; rejected: number };
type DraftStateActionInput = {
  id: string;
  version: number;
  status: Draft["status"];
};

function draftTitle(type: Draft["type"]): string {
  if (type === "recommender_email") return "Recommender email";
  if (type === "document_request") return "Document request";
  return "Statement of purpose outline";
}

function countText(counts: DraftCounts) {
  return `${counts.pending} draft${counts.pending === 1 ? "" : "s"} pending your review, ${counts.approved} approved, ${counts.rejected} rejected`;
}

export function DraftsPanel() {
  const [data, setData] = useState<
    Extract<DraftListResult, { ok: true }> | null
  >(null);
  const [subjectDrafts, setSubjectDrafts] = useState<Record<string, string>>({});
  const [bodyDrafts, setBodyDrafts] = useState<Record<string, string>>({});
  const dataRef = useRef(data);
  const subjectDraftsRef = useRef(subjectDrafts);
  const bodyDraftsRef = useRef(bodyDrafts);
  const refreshRequestRef = useRef(0);
  const mutationEpochRef = useRef(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, startTransition] = useTransition();

  function commitData(next: Extract<DraftListResult, { ok: true }> | null) {
    dataRef.current = next;
    setData(next);
  }

  const refresh = useCallback(() => {
    const requestId = ++refreshRequestRef.current;
    const mutationEpoch = mutationEpochRef.current;
    startTransition(async () => {
      try {
        const response = await listDraftsAction();
        if (
          requestId !== refreshRequestRef.current ||
          mutationEpoch !== mutationEpochRef.current
        ) {
          return;
        }
        if (!response.ok) {
          setError(response.error);
          return;
        }
        const previousDrafts = new Map(
          (dataRef.current?.drafts ?? []).map((draft) => [draft.id, draft]),
        );
        const nextSubjects: Record<string, string> = {};
        const nextBodies: Record<string, string> = {};
        for (const draft of response.drafts) {
          const previousDraft = previousDrafts.get(draft.id);
          const previousSubject = subjectDraftsRef.current[draft.id];
          const previousBody = bodyDraftsRef.current[draft.id];
          nextSubjects[draft.id] =
            previousDraft &&
            previousSubject !== undefined &&
            previousSubject !== (previousDraft.subject ?? "")
              ? previousSubject
              : draft.subject ?? "";
          nextBodies[draft.id] =
            previousDraft &&
            previousBody !== undefined &&
            previousBody !== previousDraft.body
              ? previousBody
              : draft.body;
        }
        subjectDraftsRef.current = nextSubjects;
        bodyDraftsRef.current = nextBodies;
        setSubjectDrafts(nextSubjects);
        setBodyDrafts(nextBodies);
        commitData(response);
        setError("");
      } catch {
        if (
          requestId === refreshRequestRef.current &&
          mutationEpoch === mutationEpochRef.current
        ) {
          setError("Drafts could not be refreshed. Please try again.");
        }
      }
    });
  }, []);

  useEffect(() => {
    const initialLoad = window.setTimeout(refresh, 0);
    window.addEventListener("scholarpilot:drafts-updated", refresh);
    return () => {
      window.clearTimeout(initialLoad);
      window.removeEventListener("scholarpilot:drafts-updated", refresh);
    };
  }, [refresh]);

  function applyDraft(draft: Draft) {
    refreshRequestRef.current += 1;
    mutationEpochRef.current += 1;
    const current = dataRef.current;
    if (!current) {
      refresh();
      return;
    }
    const drafts = current.drafts.some((item) => item.id === draft.id)
      ? current.drafts.map((item) => (item.id === draft.id ? draft : item))
      : [draft, ...current.drafts];
    commitData({
      ...current,
      drafts,
      sentDraftKeys: current.sentDraftKeys.filter(
        (key) => !key.startsWith(`${draft.id}:`),
      ),
      counts: {
        pending: drafts.filter((item) => item.status === "pending").length,
        approved: drafts.filter((item) => item.status === "approved").length,
        rejected: drafts.filter((item) => item.status === "rejected").length,
      },
    });
    const nextSubjects = {
      ...subjectDraftsRef.current,
      [draft.id]: draft.subject ?? "",
    };
    const nextBodies = { ...bodyDraftsRef.current, [draft.id]: draft.body };
    subjectDraftsRef.current = nextSubjects;
    bodyDraftsRef.current = nextBodies;
    setSubjectDrafts(nextSubjects);
    setBodyDrafts(nextBodies);
    setError("");
    setNotice("");
  }

  function runDraftAction(action: (input: DraftStateActionInput) => Promise<
    | { ok: true; draft: Draft }
    | { ok: false; error: string }
  >, draft: Draft) {
    setError("");
    setNotice("");
    startTransition(async () => {
      try {
        const response = await action({
          id: draft.id,
          version: draft.version,
          status: draft.status,
        });
        if (!response.ok) {
          setError(response.error);
          return;
        }
        applyDraft(response.draft);
      } catch {
        setError("The draft could not be updated. Please try again.");
      }
    });
  }

  function saveEdit(draft: Draft) {
    setError("");
    startTransition(async () => {
      try {
        const response = await editDraft({
          id: draft.id,
          version: draft.version,
          status: draft.status,
          subject:
            draft.type === "sop_outline"
              ? null
              : subjectDraftsRef.current[draft.id] ?? draft.subject ?? "",
          body: bodyDraftsRef.current[draft.id] ?? draft.body,
        });
        if (!response.ok) {
          setError(response.error);
          return;
        }
        applyDraft(response.draft);
      } catch {
        setError("The edited draft could not be saved. Please try again.");
      }
    });
  }

  function copyDraft(draft: Draft) {
    const text = draft.subject
      ? `Subject: ${draft.subject}\n\n${draft.body}`
      : draft.body;
    void navigator.clipboard.writeText(text).then(
      () => setNotice("Draft copied. You can review it and send it yourself."),
      () => setError("Could not copy the draft. Select the text and copy it manually."),
    );
  }

  function toggleSent(draft: Draft, checked: boolean) {
    const sentKey = `${draft.id}:${draft.version}`;
    if (!checked || data?.sentDraftKeys.includes(sentKey)) return;
    startTransition(async () => {
      try {
        const response = await markDraftSent({
          id: draft.id,
          version: draft.version,
          status: draft.status,
        });
        if (!response.ok) {
          setError(response.error);
          return;
        }
        refreshRequestRef.current += 1;
        mutationEpochRef.current += 1;
        const current = dataRef.current;
        if (current) {
          commitData({
            ...current,
            sentDraftKeys: [...new Set([...current.sentDraftKeys, sentKey])],
          });
        }
      } catch {
        setError("The sent status could not be saved. Please try again.");
      }
    });
  }

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Drafts</h2>
          <p className="mt-1 text-[11px] font-medium text-indigo-700">
            ScholarPilot prepares. You send.
          </p>
        </div>
        {data && (
          <p className="text-xs text-slate-500">{countText(data.counts)}</p>
        )}
      </header>

      <div className="space-y-4 p-5">
        {error && (
          <p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-800">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">
            {notice}
          </p>
        )}
        {!data && (
          <p className="text-xs text-slate-500">
            {pending ? "Loading drafts..." : "No draft list is available yet."}
          </p>
        )}
        {data?.drafts.length === 0 && (
          <p className="text-xs text-slate-500">
            No drafts yet. Use a task&apos;s Draft message button to prepare one.
          </p>
        )}

        {data?.drafts.map((draft) => {
          const subject = subjectDrafts[draft.id] ?? draft.subject ?? "";
          const body = bodyDrafts[draft.id] ?? draft.body;
          const unresolved = detectPlaceholders(subject, body);
          const sent = data.sentDraftKeys.includes(`${draft.id}:${draft.version}`);
          const mailto = buildMailto(draft.subject, draft.body);
          const dirty =
            body !== draft.body || subject !== (draft.subject ?? "");

          return (
            <article
              key={draft.id}
              className="rounded-lg border border-slate-200 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-slate-800">
                    {draftTitle(draft.type)}
                  </h3>
                  <p className="mt-0.5 text-[10px] text-slate-400">
                    Version {draft.version}
                  </p>
                </div>
                <span
                  className={`rounded-full px-2 py-1 text-[10px] font-semibold ${statusClass[draft.status]}`}
                >
                  {draft.status}
                </span>
              </div>

              {draft.subject !== null && (
                <label className="mt-3 block text-[10px] font-medium text-slate-600">
                  Subject
                  <input
                    value={subject}
                    onChange={(event) =>
                      (() => {
                        const next = {
                          ...subjectDraftsRef.current,
                          [draft.id]: event.target.value,
                        };
                        subjectDraftsRef.current = next;
                        setSubjectDrafts(next);
                      })()
                    }
                    disabled={pending}
                    className="mt-1 block w-full rounded-md border border-slate-200 px-2.5 py-2 text-xs text-slate-800 disabled:bg-slate-50"
                  />
                </label>
              )}
              <label className="mt-3 block text-[10px] font-medium text-slate-600">
                Draft body
                <textarea
                  value={body}
                  onChange={(event) =>
                    (() => {
                      const next = {
                        ...bodyDraftsRef.current,
                        [draft.id]: event.target.value,
                      };
                      bodyDraftsRef.current = next;
                      setBodyDrafts(next);
                    })()
                  }
                  rows={draft.type === "sop_outline" ? 14 : 8}
                  disabled={pending}
                  className="mt-1 block w-full resize-y rounded-md border border-slate-200 px-2.5 py-2 font-mono text-xs leading-5 text-slate-800 disabled:bg-slate-50"
                />
              </label>
              {unresolved.length > 0 && (
                <p className="mt-2 text-[10px] text-amber-800">
                  Fill in:{" "}
                  {[...new Set(unresolved)].map((placeholder, index) => (
                    <mark
                      key={`${placeholder}-${index}`}
                      className="mr-1 rounded bg-amber-100 px-1 text-amber-900"
                    >
                      {placeholder}
                    </mark>
                  ))}
                </p>
              )}

              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => saveEdit(draft)}
                  disabled={pending}
                  className="rounded-md border border-slate-200 px-2.5 py-1.5 text-[10px] font-medium text-slate-700 disabled:opacity-50"
                >
                  Edit / save new version
                </button>
                {draft.status === "pending" && (
                  <>
                    <button
                      type="button"
                      onClick={() => runDraftAction(approveDraft, draft)}
                      disabled={pending || unresolved.length > 0 || dirty}
                      title={
                        unresolved.length > 0
                          ? "Fill in all bracketed placeholders before approval."
                          : dirty
                            ? "Save your edits as a new version before approval."
                            : undefined
                      }
                      className="rounded-md bg-emerald-600 px-2.5 py-1.5 text-[10px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => runDraftAction(rejectDraft, draft)}
                      disabled={pending}
                      className="rounded-md border border-slate-200 px-2.5 py-1.5 text-[10px] font-medium text-slate-700 disabled:opacity-50"
                    >
                      Reject
                    </button>
                  </>
                )}
                {draft.status === "rejected" && (
                  <button
                    type="button"
                    onClick={() => runDraftAction(regenerateDraft, draft)}
                    disabled={pending}
                    className="rounded-md bg-indigo-600 px-2.5 py-1.5 text-[10px] font-semibold text-white disabled:opacity-50"
                  >
                    Regenerate
                  </button>
                )}
                {draft.status === "approved" && (
                  dirty ? (
                    <p className="self-center text-[10px] text-amber-800">
                      Save edits as a new version; it must be approved again before copying.
                    </p>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => copyDraft(draft)}
                        disabled={pending}
                        className="rounded-md bg-indigo-600 px-2.5 py-1.5 text-[10px] font-semibold text-white disabled:opacity-50"
                      >
                        Copy
                      </button>
                      {draft.subject !== null && (
                        <a
                          href={mailto}
                          className="rounded-md border border-slate-200 px-2.5 py-1.5 text-[10px] font-medium text-slate-700"
                        >
                          Open in email app
                        </a>
                      )}
                      <label className="inline-flex items-center gap-1.5 rounded-md bg-slate-50 px-2.5 py-1.5 text-[10px] text-slate-600">
                        <input
                          type="checkbox"
                          checked={sent}
                          onChange={(event) => toggleSent(draft, event.target.checked)}
                          disabled={pending || sent}
                          className="accent-indigo-600"
                        />
                        Mark as sent (you send it)
                      </label>
                    </>
                  )
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
