import { CalendarDays, FileCheck2, Files, ListChecks } from "lucide-react";
import { DashboardShell } from "@/components/dashboard-shell";
import { DraftsPanel } from "@/components/drafts-panel";
import { DocumentsExtractor } from "@/components/documents-extractor";
import { PlannerTimeline } from "@/components/planner-timeline";
import { CheckerDashboard } from "@/components/checker-dashboard";
import { RequirementsExtractor } from "@/components/requirements-extractor";

export default function Home() {
  return (
    <DashboardShell
      requirements={
        <>
          <PanelHeading
            icon={<ListChecks aria-hidden="true" />}
            eyebrow="01 / PROGRAM"
            title="Requirements"
            description="Review the program's criteria and verify each source quote."
          />
          <RequirementsExtractor />
          <CheckerDashboard />
        </>
      }
      documents={
        <>
          <PanelHeading
            icon={<Files aria-hidden="true" />}
            eyebrow="02 / YOUR MATERIALS"
            title="Your documents"
            description="Upload, review, and confirm the facts you want to use."
          />
          <DocumentsExtractor />
        </>
      }
      timeline={
        <>
          <PanelHeading
            icon={<CalendarDays aria-hidden="true" />}
            eyebrow="03 / NEXT STEPS"
            title="Timeline"
            description="A practical sequence of work before your deadline."
          />
          <PlannerTimeline />
        </>
      }
      drafts={<DraftsPanel />}
    />
  );
}

function PanelHeading({
  icon,
  eyebrow,
  title,
  description,
}: {
  icon: React.ReactNode;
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
