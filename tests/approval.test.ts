import { describe, expect, it } from "vitest";
import {
  approveDraft,
  buildMailto,
  detectPlaceholders,
  editDraft,
  regenerateDraft,
  rejectDraft,
} from "@/lib/approval";
import {
  AUDIT_GENESIS_HASH,
  hashAuditFields,
  verifyChain,
  type AuditRecord,
} from "@/lib/audit";
import type { Draft } from "@/lib/schemas";

const now = "2026-12-13T10:00:00.000Z";

function draft(overrides: Partial<Draft> = {}): Draft {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    type: "recommender_email",
    task_id: "task-recommendation",
    requirement_id: "recommendation-letter",
    subject: "Letter request",
    body: "Dear Professor, could you write a letter?",
    placeholders: [],
    status: "pending",
    version: 1,
    created_at: now,
    decided_at: null,
    ...overrides,
  };
}

function auditRecord(
  previousHash: string,
  seq: number,
  overrides: Partial<AuditRecord> = {},
): AuditRecord & { prev_hash: string; hash: string } {
  const event = {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
    seq,
    timestamp: now,
    actor: "human" as const,
    action: "draft_approved",
    entity_type: "draft",
    entity_id: "draft-id",
    summary: "Draft recommender_email v1 approved",
    ...overrides,
  };
  const hash = hashAuditFields(previousHash, event);
  return { ...event, prev_hash: previousHash, hash };
}

describe("draft approval state machine", () => {
  it("allows pending drafts to be approved", () => {
    const result = approveDraft(draft(), now);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.draft).toMatchObject({ status: "approved", decided_at: now });
      expect(result.event.action).toBe("draft_approved");
    }
  });

  it("allows pending drafts to be rejected", () => {
    const result = rejectDraft(draft(), now);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.draft.status).toBe("rejected");
  });

  it("resets approved drafts to pending when edited and increments version", () => {
    const result = editDraft(
      draft({ status: "approved", decided_at: now }),
      "Updated body with [Professor name]",
      "Updated subject",
      now,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.draft).toMatchObject({
        status: "pending",
        version: 2,
        decided_at: null,
        placeholders: ["[Professor name]"],
      });
    }
  });

  it("regenerates rejected drafts into a new pending version", () => {
    const result = regenerateDraft(
      draft({ status: "rejected", decided_at: now }),
      "A regenerated draft.",
      "New subject",
      now,
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.draft).toMatchObject({ status: "pending", version: 2 });
  });

  it("does not allow rejected drafts to be approved", () => {
    expect(approveDraft(draft({ status: "rejected" }), now)).toMatchObject({
      ok: false,
    });
  });

  it("does not allow approved drafts to be rejected", () => {
    expect(rejectDraft(draft({ status: "approved" }), now)).toMatchObject({
      ok: false,
    });
  });

  it("does not allow a non-rejected draft to be regenerated", () => {
    expect(regenerateDraft(draft(), "Body", null, now)).toMatchObject({
      ok: false,
    });
  });

  it("does not allow rejected drafts to be edited", () => {
    expect(editDraft(draft({ status: "rejected" }), "Body", null, now)).toMatchObject({
      ok: false,
    });
  });

  it("blocks approval and lists unresolved placeholders", () => {
    const result = approveDraft(
      draft({ body: "Hello [Professor name], meet [Date]." }),
      now,
    );
    expect(result).toMatchObject({
      ok: false,
      error: expect.stringContaining("[Professor name], [Date]"),
    });
  });

  it("blocks approval when the subject has an unresolved placeholder", () => {
    expect(
      approveDraft(draft({ subject: "Letter for [Program name]" }), now),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining("[Program name]"),
    });
  });

  it("allows approval after all placeholders are filled", () => {
    const result = approveDraft(draft({ body: "Hello Professor Lee." }), now);
    expect(result.ok).toBe(true);
  });

  it("finds all distinct bracketed placeholders", () => {
    expect(
      detectPlaceholders(
        "Dear [Professor name], please use [Your phone].",
        "[Professor name] is repeated.",
      ),
    ).toEqual(["[Professor name]", "[Your phone]"]);
  });

  it("verifies a valid audit hash chain", () => {
    const first = auditRecord(AUDIT_GENESIS_HASH, 1);
    const second = auditRecord(first.hash, 2, { action: "draft_rejected" });
    expect(verifyChain([second, first])).toEqual({ valid: true, brokenAt: null });
  });

  it("detects an altered audit summary at the changed event", () => {
    const original = auditRecord(AUDIT_GENESIS_HASH, 1);
    expect(
      verifyChain([{ ...original, summary: "Changed summary" }]),
    ).toEqual({ valid: false, brokenAt: 1 });
  });

  it("accepts hashless legacy records only before the hash chain", () => {
    const legacy: AuditRecord = {
      id: "legacy",
      seq: 1,
      timestamp: now,
      actor: "agent",
      action: "legacy_action",
      entity_type: "legacy",
      entity_id: null,
      summary: "Legacy event",
      prev_hash: null,
      hash: null,
    };
    const first = auditRecord(AUDIT_GENESIS_HASH, 2);
    expect(verifyChain([first, legacy], { lastSeq: 2, lastHash: first.hash })).toEqual({
      valid: true,
      brokenAt: null,
    });
    expect(
      verifyChain([
        first,
        legacy,
        { ...legacy, id: "trailing-legacy", seq: 3 },
      ], { lastSeq: 3, lastHash: first.hash }),
    ).toEqual({ valid: false, brokenAt: 3 });
  });

  it("rejects incomplete hash pairs and a missing terminal event", () => {
    const first = auditRecord(AUDIT_GENESIS_HASH, 1);
    expect(
      verifyChain([{ ...first, hash: null }]),
    ).toEqual({ valid: false, brokenAt: 1 });
    expect(
      verifyChain([first], { lastSeq: 2, lastHash: "missing-event-hash" }),
    ).toEqual({ valid: false, brokenAt: 2 });
  });

  it("keeps draft content out of approval audit events", () => {
    const privateBody = "PRIVATE DRAFT TEXT";
    const result = approveDraft(draft({ body: privateBody }), now);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(JSON.stringify(result.event)).not.toContain(privateBody);
      expect(result.event.summary).not.toContain(privateBody);
    }
  });

  it("URL-encodes subject and body for the email app", () => {
    expect(buildMailto("Hello, friend", "Line one\nLine two & more")).toBe(
      "mailto:?subject=Hello%2C%20friend&body=Line%20one%0D%0ALine%20two%20%26%20more",
    );
  });
});
