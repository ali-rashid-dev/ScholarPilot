"use client";

import { CalendarDays, Files, ListChecks } from "lucide-react";

export type DashboardTab = "requirements" | "documents" | "timeline";

const tabs: {
  id: DashboardTab;
  label: string;
  Icon: typeof ListChecks;
}[] = [
  { id: "requirements", label: "Requirements", Icon: ListChecks },
  { id: "documents", label: "Documents", Icon: Files },
  { id: "timeline", label: "Timeline", Icon: CalendarDays },
];

export function MobileTabBar({
  activeTab,
  onChange,
}: {
  activeTab: DashboardTab;
  onChange: (tab: DashboardTab) => void;
}) {
  return (
    <nav className="mobile-tab-bar" aria-label="Application panels">
      {tabs.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          aria-current={activeTab === id ? "page" : undefined}
          aria-label={`${label} panel`}
          onClick={() => onChange(id)}
          className={activeTab === id ? "active" : ""}
        >
          <span className="mobile-tab-icon">
            <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
            <span className="tab-count" aria-hidden="true">
              {id === "requirements" ? 9 : id === "documents" ? 5 : 3}
            </span>
          </span>
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}
