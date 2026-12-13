import { createHash, randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";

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
): { valid: boolean; brokenAt: number | null } {
  const chained = [...records]
    .filter(
      (record): record is AuditRecord & { prev_hash: string; hash: string } =>
        record.prev_hash !== null && record.hash !== null,
    )
    .sort((left, right) => left.seq - right.seq);
  let expectedPreviousHash = AUDIT_GENESIS_HASH;
  for (const record of chained) {
    const { prev_hash, hash, ...event } = record;
    if (
      prev_hash !== expectedPreviousHash ||
      hashAuditFields(prev_hash, event) !== hash
    ) {
      return { valid: false, brokenAt: record.seq };
    }
    expectedPreviousHash = hash;
  }
  return { valid: true, brokenAt: null };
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
