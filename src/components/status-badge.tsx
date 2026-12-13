import {
  AlertCircle,
  Check,
  CircleHelp,
  Clock3,
  X,
} from "lucide-react";
import type { CheckResult, Task } from "@/lib/schemas";

type BadgeStatus =
  | CheckResult["status"]
  | Task["status"]
  | "done"
  | "pending"
  | "approved"
  | "rejected";

const styles: Record<BadgeStatus, string> = {
  met: "status-badge-met",
  on_track: "status-badge-met",
  done: "status-badge-met",
  missing: "status-badge-missing",
  impossible: "status-badge-impossible",
  expired: "status-badge-expired",
  tight: "status-badge-expired",
  unclear: "status-badge-unclear",
  pending: "status-badge-expired",
  approved: "status-badge-met",
  rejected: "status-badge-unclear",
};

const labels: Record<BadgeStatus, string> = {
  met: "Met",
  on_track: "On track",
  done: "Done",
  missing: "Missing",
  impossible: "Impossible",
  expired: "Expired",
  tight: "Tight",
  unclear: "Needs review",
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
};

const Icon: Record<BadgeStatus, typeof Check> = {
  met: Check,
  on_track: Check,
  done: Check,
  missing: X,
  impossible: AlertCircle,
  expired: Clock3,
  tight: Clock3,
  unclear: CircleHelp,
  pending: Clock3,
  approved: Check,
  rejected: X,
};

export function StatusBadge({
  status,
  count,
  label,
}: {
  status: BadgeStatus;
  count?: number;
  label?: string;
}) {
  const StatusIcon = Icon[status];
  return (
    <span className={`status-badge ${styles[status]}`}>
      <StatusIcon size={13} strokeWidth={2} aria-hidden="true" />
      <span>{label ?? labels[status]}</span>
      {count !== undefined && <span className="status-count">{count}</span>}
    </span>
  );
}
