import { FileText, Plus } from "lucide-react";

export function EmptyState({
  title,
  description,
  action,
  onAction,
}: {
  title: string;
  description: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <div className="empty-state">
      <span className="empty-illustration" aria-hidden="true">
        <FileText size={28} strokeWidth={1.4} />
        <span />
      </span>
      <h3>{title}</h3>
      <p>{description}</p>
      {action && onAction && (
        <button type="button" onClick={onAction} className="button-primary">
          <Plus size={15} aria-hidden="true" />
          {action}
        </button>
      )}
    </div>
  );
}
