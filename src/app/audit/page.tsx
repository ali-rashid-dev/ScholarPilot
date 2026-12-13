import { Suspense } from "react";
import { desc } from "drizzle-orm";
import { AuditViewer } from "@/components/audit-viewer";
import { verifyChain, type AuditRecord } from "@/lib/audit";
import { db } from "@/lib/db";
import { auditLog } from "@/lib/db/schema";

export default function AuditPage() {
  return (
    <Suspense fallback={<p className="p-6 text-muted-foreground">Loading audit log...</p>}>
      <AuditLog />
    </Suspense>
  );
}

async function AuditLog() {
  const rows = await db.select().from(auditLog).orderBy(desc(auditLog.seq));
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
  const verification = verifyChain(events);

  return (
    <AuditViewer
      events={events}
      chainValid={verification.valid}
      brokenAt={verification.brokenAt}
    />
  );
}
