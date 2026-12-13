import { CalendarDays, Files, ListChecks } from "lucide-react";
import { DashboardShell } from "@/components/dashboard-shell";
import { DraftsPanel } from "@/components/drafts-panel";
import { DocumentsExtractor } from "@/components/documents-extractor";
import { PlannerTimeline } from "@/components/planner-timeline";
import { CheckerDashboard } from "@/components/checker-dashboard";
import { RequirementsExtractor } from "@/components/requirements-extractor";
import type { ReactNode } from "react";

export default function Home() {
  return (
    <DashboardShell
      requirements={<RequirementsPanel />}
      documents={<DocumentsPanel />}
      timeline={<TimelinePanel />}
      drafts={<DraftsPanel />}
    />
  );
}

function RequirementsPanel() {
  return (
    <>
      <PanelHeading
        icon={<ListChecks aria-hidden="true" />}
        eyebrow="01 / PROGRAM"
        title="Requirements"
        description="Review the program's criteria and verify each source quote."
      />
      <RequirementsExtractor />
    </>
  );
}

function DocumentsPanel() {
  return (
    <>
      <PanelHeading
        icon={<Files aria-hidden="true" />}
        eyebrow="02 / YOUR MATERIALS"
        title="Your documents"
        description="Upload, review, and confirm the facts you want to use."
      />
      <div className="panel-content">
        <DocumentsExtractor />
        <CheckerDashboard />
      </div>
    </>
  );
}

function TimelinePanel() {
  return (
    <>
      <PanelHeading
        icon={<CalendarDays aria-hidden="true" />}
        eyebrow="03 / NEXT STEPS"
        title="Timeline"
        description="A practical sequence of work before your deadline."
      />
      <div className="panel-content">
        <PlannerTimeline />
      </div>
    </>
  );
}

function PanelHeading({
  icon,
  eyebrow,
  title,
  description,
}: {
  icon: ReactNode;
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <div className="panel-heading">
      <div className="panel-heading-icon">{icon}</div>
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
    </div>
  );
}
