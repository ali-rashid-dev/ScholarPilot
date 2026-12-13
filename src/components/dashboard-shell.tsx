"use client";

import { useEffect, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  ArrowUpRight,
  CalendarDays,
  Check,
  FileText,
  HelpCircle,
  ListChecks,
  Menu,
  X,
} from "lucide-react";
import type { CheckResult } from "@/lib/schemas";
import { EmptyState } from "@/components/empty-state";
import { MobileTabBar, type DashboardTab } from "@/components/mobile-tab-bar";
import { StatusBadge } from "@/components/status-badge";

type HeroResult = {
  id: string;
  status: CheckResult["status"];
  label?: string;
};

const HeroScene = dynamic(
  () => import("@/components/HeroScene").then((module) => module.HeroScene),
  {
    ssr: false,
    loading: () => <div className="hero-skeleton" aria-hidden="true" />,
  },
);

const demoRequirements = [
  ["ielts-min-band", "IELTS overall band", "met"],
  ["minimum-cgpa", "Minimum CGPA 3.2", "met"],
  ["bachelors-degree", "Bachelor's degree", "met"],
  ["two-references", "Two recommendation letters", "met"],
  ["academic-transcript", "Official academic transcript", "missing"],
  ["statement-purpose", "Statement of purpose", "missing"],
  ["valid-passport", "Passport valid through deadline", "missing"],
  ["application-deadline", "Submit before 15 March 2027", "expired"],
  ["research-proposal", "Research proposal", "unclear"],
] as const;

const demoDocuments = [
  ["Academic transcript.pdf", "Needs upload"],
  ["IELTS Test Report.pdf", "Reviewed"],
  ["Passport scan.pdf", "Reviewed"],
  ["Bachelor degree.pdf", "Reviewed"],
  ["CV - Maya Chen.pdf", "Reviewed"],
] as const;

const demoTasks = [
  ["Request recommendation letters", "12 Dec 2026", "5 days", "on_track"],
  ["Order official transcript", "18 Dec 2026", "7 days", "tight"],
  ["Write statement of purpose", "02 Jan 2027", "21 days", "on_track"],
] as const;

const demoHeroResults: HeroResult[] = demoRequirements.map(([id, label, status]) => ({
  id,
  label,
  status,
}));

export function DashboardShell({
  requirements,
  documents,
  timeline,
  drafts,
}: {
  requirements: ReactNode;
  documents: ReactNode;
  timeline: ReactNode;
  drafts: ReactNode;
}) {
  const [activeTab, setActiveTab] = useState<DashboardTab>("requirements");
  const [programName, setProgramName] = useState("Meridian Future Leaders");
  const [deadline, setDeadline] = useState<string | null>(null);
  const [results, setResults] = useState<HeroResult[]>([]);
  const [hasData, setHasData] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [tabCounts, setTabCounts] = useState<Record<DashboardTab, number>>({
    requirements: 0,
    documents: 0,
    timeline: 0,
  });

  useEffect(() => {
    const handleResults = (event: Event) => {
      const customEvent = event as CustomEvent<HeroResult[]>;
      setResults(customEvent.detail ?? []);
    };
    const handleDashboard = (event: Event) => {
      const customEvent = event as CustomEvent<{
        hasData: boolean;
        requirementsCount?: number;
        documentsCount?: number;
        timelineCount?: number;
      }>;
      setHasData(customEvent.detail?.hasData ?? false);
      setTabCounts((current) => ({
        requirements: customEvent.detail?.requirementsCount ?? current.requirements,
        documents: customEvent.detail?.documentsCount ?? current.documents,
        timeline: customEvent.detail?.timelineCount ?? current.timeline,
      }));
    };
    const handleDeadline = (event: Event) => {
      const customEvent = event as CustomEvent<{ deadline: string }>;
      setDeadline(customEvent.detail?.deadline ?? null);
    };
    window.addEventListener("scholarpilot:hero-results", handleResults);
    window.addEventListener("scholarpilot:dashboard-state", handleDashboard);
    window.addEventListener("scholarpilot:plan-updated", handleDeadline);
    return () => {
      window.removeEventListener("scholarpilot:hero-results", handleResults);
      window.removeEventListener("scholarpilot:dashboard-state", handleDashboard);
      window.removeEventListener("scholarpilot:plan-updated", handleDeadline);
    };
  }, []);

  const visibleResults = demoMode
    ? demoHeroResults
    : results;
  const counts = visibleResults.reduce(
    (total, result) => ({ ...total, [result.status]: total[result.status] + 1 }),
    { met: 0, missing: 0, expired: 0, unclear: 0 },
  );
  const allPanelsHaveData = hasData || demoMode;
  const visibleTabCounts = demoMode
    ? { requirements: 9, documents: 5, timeline: 3 }
    : tabCounts;

  function loadDemo() {
    setDemoMode(true);
  }

  function focusProgramText() {
    document.querySelector<HTMLTextAreaElement>('textarea[name="text"]')?.focus();
  }

  return (
    <div className="scholarpilot-app">
      <Header
        programName={programName}
        onProgramNameChange={setProgramName}
        deadline={demoMode ? "2027-03-15" : deadline}
      />

      <main className="dashboard-main">
        <section className="hero-wrap" aria-label="Application overview">
          <div className="hero-copy">
            <p className="eyebrow">YOUR APPLICATION, IN GOOD ORDER</p>
            <h1>A thoughtful path to your next chapter.</h1>
            <p>Scholarship preparation, one clear step at a time.</p>
          </div>
          <div className="hero-art">
            <HeroScene results={visibleResults} />
          </div>
          {!allPanelsHaveData && !demoMode && (
            <button type="button" className="demo-button" onClick={loadDemo}>
              <Menu size={15} aria-hidden="true" />
              Load demo data
            </button>
          )}
          {demoMode && (
            <div className="demo-banner">
              <span>Exploring a sample application</span>
              <button type="button" onClick={() => setDemoMode(false)}>
                <X size={14} aria-hidden="true" /> Exit demo
              </button>
            </div>
          )}
        </section>

        <SummaryBar counts={counts} />

        <MobileTabBar
          activeTab={activeTab}
          onChange={setActiveTab}
          counts={visibleTabCounts}
        />

        {demoMode ? (
          <DemoPanels activeTab={activeTab} />
        ) : (
          <div className="workspace-grid" data-active-tab={activeTab}>
            <section id="requirements" className="workspace-panel panel-requirements">
              <div className="panel-scroll">
                {!hasData && (
                  <EmptyState
                    title="Start with the scholarship page"
                    description="Paste the official program details and ScholarPilot will organize every requirement."
                    action="Paste a scholarship page to begin"
                    onAction={focusProgramText}
                  />
                )}
                {requirements}
              </div>
            </section>
            <section id="documents" className="workspace-panel panel-documents">
              <div className="panel-scroll">{documents}</div>
            </section>
            <section id="timeline" className="workspace-panel panel-timeline">
              <div className="panel-scroll">{timeline}</div>
            </section>
          </div>
        )}

        <section id="drafts" className="drafts-section">
          <div className="section-rule">
            <span>PREPARED FOR YOUR REVIEW</span>
          </div>
          {drafts}
        </section>
      </main>
      <footer className="site-footer">
        <span className="footer-mark"><Check size={14} aria-hidden="true" /></span>
        ScholarPilot prepares. You send.
      </footer>
    </div>
  );
}

function Header({
  programName,
  onProgramNameChange,
  deadline,
}: {
  programName: string;
  onProgramNameChange: (value: string) => void;
  deadline: string | null;
}) {
  const daysLeft = deadline
    ? Math.max(
        0,
        Math.ceil(
          (new Date(`${deadline}T00:00:00`).getTime() -
            new Date(new Date().toDateString()).getTime()) /
            86_400_000,
        ),
      )
    : null;

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link href="/" className="wordmark" aria-label="ScholarPilot home">
          <span className="wordmark-mark">
            <FileText size={19} aria-hidden="true" />
          </span>
          <span>ScholarPilot</span>
        </Link>
        <div className="header-program">
          <label htmlFor="program-name">Program</label>
          <input
            id="program-name"
            value={programName}
            onChange={(event) => onProgramNameChange(event.target.value)}
            aria-label="Program name"
          />
        </div>
        <div className="header-links">
          <span className="deadline-chip">
            <CalendarDays size={14} aria-hidden="true" />
            {deadline
              ? `Deadline: ${new Date(`${deadline}T12:00:00`).toLocaleDateString(
                  "en-GB",
                  { day: "numeric", month: "short", year: "numeric" },
                )}, ${daysLeft} days left`
              : "Deadline: add a date"}
          </span>
          <a href="#drafts">Drafts</a>
          <Link href="/audit">Audit log <ArrowUpRight size={13} /></Link>
        </div>
      </div>
      <p className="tagline">
        Your documents, checked. Your deadlines, planned. You press submit.
      </p>
    </header>
  );
}

function SummaryBar({
  counts,
}: {
  counts: Record<CheckResult["status"], number>;
}) {
  return (
    <div className="hero-caption" aria-label="Requirements summary">
      <span className="caption-label">APPLICATION SNAPSHOT</span>
      <div className="summary-badges">
        <StatusBadge status="met" count={counts.met} />
        <StatusBadge status="missing" count={counts.missing} />
        <StatusBadge status="expired" count={counts.expired} />
        <StatusBadge status="unclear" count={counts.unclear} />
      </div>
    </div>
  );
}

function DemoPanels({ activeTab }: { activeTab: DashboardTab }) {
  return (
    <div className="workspace-grid demo-grid" data-active-tab={activeTab}>
      <section id="requirements" className="workspace-panel panel-requirements">
        <div className="panel-scroll">
          <div className="panel-heading">
            <div className="panel-heading-icon"><ListChecks aria-hidden="true" /></div>
            <div><p className="eyebrow">01 / PROGRAM</p><h2>Requirements</h2><p>Meridian Future Leaders Scholarship · 9 criteria</p></div>
          </div>
          <div className="demo-requirement-list">
            {demoRequirements.map(([id, label, status], index) => (
              <article key={id} className="demo-requirement">
                <div className="demo-card-top">
                  <span className="demo-number">{String(index + 1).padStart(2, "0")}</span>
                  <h3>{label}</h3>
                  <StatusBadge status={status} />
                </div>
                <p className="demo-meta">{index % 2 ? "Eligibility" : "Document"} · {index < 7 ? "Mandatory" : "Optional"}</p>
                <blockquote>“Applicants must provide evidence that meets the stated programme requirements.”</blockquote>
              </article>
            ))}
          </div>
        </div>
      </section>
      <section id="documents" className="workspace-panel panel-documents">
        <div className="panel-scroll">
          <div className="panel-heading">
            <div className="panel-heading-icon"><FileText aria-hidden="true" /></div>
            <div><p className="eyebrow">02 / YOUR MATERIALS</p><h2>Your documents</h2><p>Five documents in your working folder.</p></div>
          </div>
          <div className="demo-document-list">
            {demoDocuments.map(([filename, state], index) => (
              <article key={filename} className="demo-document">
                <span className="document-icon"><FileText size={16} aria-hidden="true" /></span>
                <span className="document-name">{filename}</span>
                <StatusBadge status={index === 0 ? "missing" : "met"} label={state} />
              </article>
            ))}
          </div>
          <h3 className="demo-subheading">Facts for your review</h3>
          <div className="demo-facts">
            <p><span>IELTS overall</span><strong>7.5</strong></p>
            <p><span>Degree</span><strong>Bachelor of Arts</strong></p>
            <p><span>Institution</span><strong>Northbridge University</strong></p>
            <p><span>Graduation date</span><strong>June 2025</strong></p>
          </div>
          <div className="demo-statuses">
            <h3 className="demo-subheading">Requirement checks</h3>
            {demoRequirements.slice(0, 5).map(([id, label, status]) => (
              <p key={id}><span>{label}</span><StatusBadge status={status} /></p>
            ))}
          </div>
        </div>
      </section>
      <section id="timeline" className="workspace-panel panel-timeline">
        <div className="panel-scroll">
          <div className="panel-heading">
            <div className="panel-heading-icon"><CalendarDays aria-hidden="true" /></div>
            <div><p className="eyebrow">03 / NEXT STEPS</p><h2>Timeline</h2><p>Deadline: 15 March 2027 · 92 days left</p></div>
          </div>
          <div className="demo-impossible">
            <div className="demo-card-top"><HelpCircle size={16} aria-hidden="true" /><strong>One task needs your attention soon</strong></div>
            <h3>Obtain official academic transcript</h3>
            <p>Allow extra time for the registrar to prepare and certify your record.</p>
          </div>
          <div className="demo-task-list">
            {demoTasks.map(([title, date, estimate, status]) => (
              <article className="demo-task" key={title}>
                <span className={`timeline-dot status-${status}`} aria-hidden="true" />
                <div>
                  <div className="demo-card-top"><h3>{title}</h3><StatusBadge status={status} /></div>
                  <p>Start by {date} · {estimate} estimate</p>
                  <label><input type="checkbox" /> Mark complete</label>
                  <button type="button" className="demo-outline-button">Draft message</button>
                </div>
              </article>
            ))}
          </div>
          <button type="button" className="demo-outline-button calendar-demo"><CalendarDays size={14} /> Download calendar (.ics)</button>
        </div>
      </section>
    </div>
  );
}
