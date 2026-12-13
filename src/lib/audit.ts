import { createHash, randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import type { Draft } from "@/lib/schemas";

export const AUDIT_GENESIS_HASH = "GENESIS";

export interface AuditRecord {
  id: string;
  seq: number;
  timestamp: string;
  actor: "agent" | "human";
  action: string;
  entity_type: string;
  entity_id: string | null;
  summary: string;
  prev_hash: string | null;
  hash: string | null;
}

export interface AuditChainHead {
  lastSeq: number;
  lastHash: string;
}

export interface AuditEvent extends Omit<AuditRecord, "prev_hash" | "hash"> {
  prev_hash: string;
  hash: string;
}

export type AuditEventInput = Omit<
  AuditEvent,
  "id" | "seq" | "prev_hash" | "hash"
>;

type HashableAuditEvent = Omit<AuditEvent, "prev_hash" | "hash">;

export function hashAuditFields(
  prevHash: string,
  event: HashableAuditEvent,
): string {
  return createHash("sha256")
    .update(prevHash + JSON.stringify(event))
    .digest("hex");
}

export function verifyChain(
  records: readonly AuditRecord[],
  head?: AuditChainHead | null,
): { valid: boolean; brokenAt: number | null } {
  const ordered = [...records].sort((left, right) => left.seq - right.seq);
  const chained: (AuditRecord & { prev_hash: string; hash: string })[] = [];
  let expectedPreviousHash = AUDIT_GENESIS_HASH;
  let lastSequence = 0;
  for (const record of ordered) {
    if (record.seq !== lastSequence + 1) {
      return { valid: false, brokenAt: record.seq };
    }
    lastSequence = record.seq;
    if (record.prev_hash === null && record.hash === null) {
      if (chained.length > 0) return { valid: false, brokenAt: record.seq };
      continue;
    }
    if (record.prev_hash === null || record.hash === null) {
      return { valid: false, brokenAt: record.seq };
    }
    const { prev_hash, hash, ...event } = record;
    if (
      prev_hash !== expectedPreviousHash ||
      hashAuditFields(prev_hash, event) !== hash
    ) {
      return { valid: false, brokenAt: record.seq };
    }
    chained.push(record as AuditRecord & { prev_hash: string; hash: string });
    expectedPreviousHash = hash;
  }
  if (head !== undefined) {
    if (!head) return { valid: false, brokenAt: 1 };
    const headFailureAt = Math.max(1, head.lastSeq, lastSequence);
    if (head.lastSeq !== lastSequence) {
      return { valid: false, brokenAt: headFailureAt };
    }
    const lastRecord = chained.at(-1);
    if (lastRecord) {
      if (lastRecord.seq !== head.lastSeq || lastRecord.hash !== head.lastHash) {
        return { valid: false, brokenAt: headFailureAt };
      }
    } else if (head.lastHash !== AUDIT_GENESIS_HASH) {
      return { valid: false, brokenAt: headFailureAt };
    }
  }
  return { valid: true, brokenAt: null };
}

type DraftMutation =
  | { kind: "insert"; draft: Draft }
  | { kind: "update"; previous: Draft; next: Draft }
  | {
      kind: "check";
      expected: Pick<Draft, "id" | "version" | "status">;
    };

export async function logDraftEvent(
  input: AuditEventInput,
  mutation: DraftMutation,
): Promise<AuditEvent | null> {
  if (!input.summary.trim() || input.summary.length > 500) {
    throw new Error("Audit summaries must be non-empty and at most 500 characters.");
  }
  const { db } = await import("@/lib/db");
  const { auditChainHead } = await import("@/lib/db/schema");

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const [head] = await db
      .select()
      .from(auditChainHead)
      .where(eq(auditChainHead.id, "default"))
      .limit(1);
    if (!head) throw new Error("Audit chain head is missing.");

    const id = randomUUID();
    const seq = head.lastSeq + 1;
    const event: HashableAuditEvent = {
      id,
      seq,
      timestamp: input.timestamp,
      actor: input.actor,
      action: input.action,
      entity_type: input.entity_type,
      entity_id: input.entity_id,
      summary: input.summary,
    };
    const hash = hashAuditFields(head.lastHash, event);

    let draftMutation: ReturnType<typeof sql>;
    if (mutation.kind === "insert") {
      const draft = mutation.draft;
      draftMutation = sql`
        changed_draft AS (
          INSERT INTO "drafts" (
            "id", "type", "content", "status", "created_at", "reviewed_at",
            "task_id", "requirement_id", "subject", "body", "placeholders",
            "version", "decided_at"
          )
          SELECT
            ${draft.id}::uuid, ${draft.type}, ${draft.body}, ${draft.status},
            ${new Date(draft.created_at)}::timestamptz,
            ${draft.decided_at ? new Date(draft.decided_at) : null}::timestamptz,
            ${draft.task_id}, ${draft.requirement_id}, ${draft.subject},
            ${draft.body}, ${sql.param(draft.placeholders)}::text[], ${draft.version}::integer,
            ${draft.decided_at ? new Date(draft.decided_at) : null}::timestamptz
          FROM locked_head
          RETURNING "id"
        )
      `;
    } else if (mutation.kind === "update") {
      const { previous, next } = mutation;
      draftMutation = sql`
        changed_draft AS (
          UPDATE "drafts"
          SET
            "type" = ${next.type},
            "task_id" = ${next.task_id},
            "requirement_id" = ${next.requirement_id},
            "subject" = ${next.subject},
            "body" = ${next.body},
            "content" = ${next.body},
            "placeholders" = ${sql.param(next.placeholders)}::text[],
            "status" = ${next.status},
            "version" = ${next.version}::integer,
            "decided_at" = ${next.decided_at ? new Date(next.decided_at) : null}::timestamptz,
            "reviewed_at" = ${next.decided_at ? new Date(next.decided_at) : null}::timestamptz
          WHERE
            "id" = ${previous.id}::uuid
            AND "status" = ${previous.status}
            AND "version" = ${previous.version}::integer
            AND EXISTS (SELECT 1 FROM locked_head)
          RETURNING "id"
        )
      `;
    } else {
      const { expected } = mutation;
      draftMutation = sql`
        changed_draft AS (
          SELECT "id"
          FROM "drafts"
          WHERE
            "id" = ${expected.id}::uuid
            AND "status" = ${expected.status}
            AND "version" = ${expected.version}::integer
            AND EXISTS (SELECT 1 FROM locked_head)
          FOR UPDATE
        )
      `;
    }

    const result = await db.execute<{ id: string }>(sql`
      WITH locked_head AS MATERIALIZED (
        SELECT "id"
        FROM "audit_chain_head"
        WHERE
          "id" = 'default'
          AND "last_seq" = ${head.lastSeq}::integer
          AND "last_hash" = ${head.lastHash}
        FOR UPDATE
      ),
      ${draftMutation},
      advanced_head AS (
        UPDATE "audit_chain_head"
        SET "last_seq" = ${seq}::integer, "last_hash" = ${hash}
        WHERE
          "id" = 'default'
          AND "last_seq" = ${head.lastSeq}::integer
          AND "last_hash" = ${head.lastHash}
          AND EXISTS (SELECT 1 FROM changed_draft)
        RETURNING "id"
      ),
      recorded_event AS (
        INSERT INTO "audit_log" (
          "id", "seq", "actor", "action", "entity_type", "entity_id",
          "summary", "prev_hash", "hash", "timestamp"
        )
        SELECT
          ${id}::uuid, ${seq}::integer, ${input.actor}, ${input.action},
          ${input.entity_type}, ${input.entity_id}, ${input.summary},
          ${head.lastHash}, ${hash}, ${input.timestamp}::timestamptz
        FROM advanced_head
        RETURNING "id"
      )
      SELECT "id" FROM recorded_event
    `);

    if (result.rows.length > 0) {
      return { ...event, prev_hash: head.lastHash, hash };
    }
    if (mutation.kind !== "insert") {
      const expected =
        mutation.kind === "update" ? mutation.previous : mutation.expected;
      const { drafts } = await import("@/lib/db/schema");
      const [current] = await db
        .select({ status: drafts.status, version: drafts.version })
        .from(drafts)
        .where(eq(drafts.id, expected.id))
        .limit(1);
      if (!current || current.status !== expected.status || current.version !== expected.version) {
        return null;
      }
    }
  }
  throw new Error("Could not append draft audit event after concurrent updates.");
}

export async function logEvent(input: AuditEventInput): Promise<AuditEvent> {
  if (!input.summary.trim() || input.summary.length > 500) {
    throw new Error("Audit summaries must be non-empty and at most 500 characters.");
  }
  const { db } = await import("@/lib/db");
  const { auditChainHead, auditLog } = await import("@/lib/db/schema");

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const [head] = await db
      .select()
      .from(auditChainHead)
      .where(eq(auditChainHead.id, "default"))
      .limit(1);
    if (!head) throw new Error("Audit chain head is missing.");

    const id = randomUUID();
    const seq = head.lastSeq + 1;
    const event: HashableAuditEvent = {
      id,
      seq,
      timestamp: input.timestamp,
      actor: input.actor,
      action: input.action,
      entity_type: input.entity_type,
      entity_id: input.entity_id,
      summary: input.summary,
    };
    const hash = hashAuditFields(head.lastHash, event);

    const result = await db.batch([
      db
        .update(auditChainHead)
        .set({ lastSeq: seq, lastHash: hash })
        .where(
          and(
            eq(auditChainHead.id, "default"),
            eq(auditChainHead.lastSeq, head.lastSeq),
            eq(auditChainHead.lastHash, head.lastHash),
          ),
        )
        .returning({ lastSeq: auditChainHead.lastSeq }),
      db
        .insert(auditLog)
        .select(
          db
            .select({
              id: sql<string>`${id}::uuid`.as("id"),
              seq: sql<number>`${seq}::integer`.as("seq"),
              actor: sql<"agent" | "human">`${input.actor}`.as("actor"),
              action: sql<string>`${input.action}`.as("action"),
              entityType: sql<string>`${input.entity_type}`.as("entityType"),
              entityId: sql<string | null>`${input.entity_id}`.as("entityId"),
              summary: sql<string>`${input.summary}`.as("summary"),
              prevHash: sql<string>`${head.lastHash}`.as("prevHash"),
              hash: sql<string>`${hash}`.as("hash"),
              metadata: sql<Record<string, unknown> | null>`null`.as("metadata"),
              timestamp: sql<Date>`${input.timestamp}::timestamptz`.as(
                "timestamp",
              ),
            })
            .from(auditChainHead)
            .where(
              and(
                eq(auditChainHead.id, "default"),
                eq(auditChainHead.lastSeq, seq),
                eq(auditChainHead.lastHash, hash),
              ),
            ),
        )
        .returning(),
    ]);

    if (result[0].length === 0 || result[1].length === 0) continue;
    return {
      ...event,
      prev_hash: head.lastHash,
      hash,
    };
  }
  throw new Error("Could not append audit event after concurrent updates.");
}
