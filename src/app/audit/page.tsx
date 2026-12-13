import { Suspense } from "react";
import { connection } from "next/server";
import { desc, eq } from "drizzle-orm";
import { AuditViewer } from "@/components/audit-viewer";
import { verifyChain, type AuditRecord } from "@/lib/audit";

export default function AuditPage() {
  return (
    <Suspense fallback={<p className="p-6 text-muted-foreground">Loading audit log...</p>}>
      <AuditLog />
    </Suspense>
  );
}

async function AuditLog() {
  await connection();
  const [{ db }, { auditChainHead, auditLog }] = await Promise.all([
    import("@/lib/db"),
    import("@/lib/db/schema"),
  ]);
  const [rows, heads] = await Promise.all([
    db.select().from(auditLog).orderBy(desc(auditLog.seq)),
    db.select().from(auditChainHead).where(eq(auditChainHead.id, "default")).limit(1),
  ]);
  const events: AuditRecord[] = rows.map((row) => ({
    id: row.id,
    seq: row.seq,
    timestamp: row.timestamp.toISOString(),
    actor: row.actor,
    action: row.action,
    entity_type: row.entityType,
    entity_id: row.entityId,
    summary: row.summary,
    prev_hash: row.prevHash,
    hash: row.hash,
  }));
  const verification = verifyChain(
    events,
    heads[0]
      ? { lastSeq: heads[0].lastSeq, lastHash: heads[0].lastHash }
      : null,
  );

  return (
    <AuditViewer
      events={events}
      chainValid={verification.valid}
      brokenAt={verification.brokenAt}
    />
  );
}
