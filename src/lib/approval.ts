import type { Draft } from "@/lib/schemas";

export interface ApprovalAuditEvent {
  timestamp: string;
  actor: "agent" | "human";
  action: string;
  entity_type: "draft";
  entity_id: string;
  summary: string;
}

export type DraftTransition =
  | { ok: true; draft: Draft; event: ApprovalAuditEvent }
  | { ok: false; error: string };

export function detectPlaceholders(...values: (string | null)[]): string[] {
  return [
    ...new Set(
      values.flatMap((value) => value?.match(/\[[^\[\]\r\n]+\]/g) ?? []),
    ),
  ];
}

function eventFor(
  draft: Draft,
  timestamp: string,
  actor: ApprovalAuditEvent["actor"],
  action: string,
  summary: string,
): ApprovalAuditEvent {
  return {
    timestamp,
    actor,
    action,
    entity_type: "draft",
    entity_id: draft.id,
    summary,
  };
}

export function editDraft(
  draft: Draft,
  newBody: string,
  newSubject: string | null,
  now: string,
): DraftTransition {
  if (draft.status === "rejected") {
    return { ok: false, error: "Rejected drafts must be regenerated before editing." };
  }
  const edited: Draft = {
    ...draft,
    body: newBody,
    subject: newSubject,
    placeholders: detectPlaceholders(newSubject, newBody),
    status: "pending",
    version: draft.version + 1,
    decided_at: null,
  };
  return {
    ok: true,
    draft: edited,
    event: eventFor(
      edited,
      now,
      "human",
      "draft_edited",
      `Draft ${edited.type} v${edited.version} edited`,
    ),
  };
}

export function approveDraft(draft: Draft, now: string): DraftTransition {
  if (draft.status !== "pending") {
    return { ok: false, error: `A ${draft.status} draft cannot be approved.` };
  }
  const placeholders = detectPlaceholders(draft.subject, draft.body);
  if (placeholders.length > 0) {
    return {
      ok: false,
      error: `Fill in these placeholders before approval: ${placeholders.join(", ")}`,
    };
  }
  const approved: Draft = { ...draft, status: "approved", decided_at: now };
  return {
    ok: true,
    draft: approved,
    event: eventFor(
      approved,
      now,
      "human",
      "draft_approved",
      `Draft ${approved.type} v${approved.version} approved`,
    ),
  };
}

export function rejectDraft(draft: Draft, now: string): DraftTransition {
  if (draft.status !== "pending") {
    return { ok: false, error: `A ${draft.status} draft cannot be rejected.` };
  }
  const rejected: Draft = { ...draft, status: "rejected", decided_at: now };
  return {
    ok: true,
    draft: rejected,
    event: eventFor(
      rejected,
      now,
      "human",
      "draft_rejected",
      `Draft ${rejected.type} v${rejected.version} rejected`,
    ),
  };
}

export function regenerateDraft(
  draft: Draft,
  newBody: string,
  newSubject: string | null,
  now: string,
): DraftTransition {
  if (draft.status !== "rejected") {
    return { ok: false, error: "Only rejected drafts can be regenerated." };
  }
  const regenerated: Draft = {
    ...draft,
    body: newBody,
    subject: newSubject,
    placeholders: detectPlaceholders(newSubject, newBody),
    status: "pending",
    version: draft.version + 1,
    decided_at: null,
  };
  return {
    ok: true,
    draft: regenerated,
    event: eventFor(
      regenerated,
      now,
      "agent",
      "draft_regenerated",
      `Draft ${regenerated.type} v${regenerated.version} regenerated`,
    ),
  };
}

export function buildMailto(subject: string | null, body: string): string {
  const encodedSubject = subject ? `subject=${encodeURIComponent(subject)}&` : "";
  const normalizedBody = body.replace(/\r\n|\r|\n/g, "\r\n");
  return `mailto:?${encodedSubject}body=${encodeURIComponent(normalizedBody)}`;
}
