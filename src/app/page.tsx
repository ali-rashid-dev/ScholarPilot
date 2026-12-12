import {
  ArrowUpRight,
  BadgeCheck,
  BookOpenCheck,
  CalendarDays,
  Check,
  ChevronRight,
  CircleAlert,
  Clock3,
  FileCheck2,
  FileText,
  GraduationCap,
  Plus,
  Sparkles,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";

type RequirementStatus = "met" | "missing" | "at risk" | "review";

const requirements: {
  label: string;
  detail: string;
  status: RequirementStatus;
}[] = [
  { label: "Academic transcript", detail: "Official · uploaded", status: "met" },
  { label: "Minimum CGPA 3.5", detail: "Current CGPA 3.72", status: "met" },
  { label: "Two recommendation letters", detail: "2 letters on file", status: "met" },
  { label: "Personal statement", detail: "Draft ready for review", status: "met" },
  { label: "Valid passport", detail: "Expires Sep 2027", status: "at risk" },
  { label: "Proof of citizenship", detail: "Add a supporting document", status: "missing" },
  { label: "Financial need statement", detail: "Not found in documents", status: "missing" },
  { label: "English proficiency score", detail: "IELTS score report needed", status: "missing" },
  { label: "Community involvement", detail: "Confirm eligible activities", status: "review" },
];

const documents = [
  { name: "Official transcript.pdf", meta: "Uploaded today · Verified", icon: FileCheck2 },
  { name: "Passport scan.pdf", meta: "Uploaded yesterday · Expires Sep 2027", icon: FileText },
  { name: "Recommendation letters", meta: "2 documents · Verified", icon: FileCheck2 },
];

const timeline = [
  { date: "MAR 12", title: "Request IELTS score report", hint: "Needed to complete eligibility", state: "next" },
  { date: "MAR 18", title: "Review personal statement", hint: "Your approval is required", state: "review" },
  { date: "MAR 24", title: "Application deadline", hint: "Final materials due", state: "deadline" },
];

function StatusPill({ status }: { status: RequirementStatus }) {
  const styles: Record<RequirementStatus, string> = {
    met: "bg-emerald-50 text-emerald-700",
    missing: "bg-rose-50 text-rose-700",
    "at risk": "bg-amber-50 text-amber-800",
    review: "bg-slate-100 text-slate-600",
  };
  const Icon =
    status === "met"
      ? Check
      : status === "at risk" || status === "missing"
        ? CircleAlert
        : Clock3;

  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold capitalize ${styles[status]}`}>
      <Icon className="size-3" aria-hidden="true" />
      {status}
    </span>
  );
}

function PanelHeading({
  icon: Icon,
  title,
  count,
}: {
  icon: typeof FileText;
  title: string;
  count?: string;
}) {
  return (
    <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
      <div className="flex items-center gap-2.5">
        <Icon className="size-[17px] text-slate-500" aria-hidden="true" />
        <h2 className="text-sm font-semibold tracking-tight text-slate-900">{title}</h2>
      </div>
      {count && <span className="text-xs text-slate-400">{count}</span>}
    </div>
  );
}

export default function Home() {
  return (
    <main className="min-h-screen bg-[#f7f8fa] text-slate-900">
      <header className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between px-5 py-4 sm:px-8">
          <div className="flex items-center gap-3">
            <div className="grid size-9 place-items-center rounded-xl bg-indigo-600 text-white shadow-sm shadow-indigo-200">
              <GraduationCap className="size-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-[15px] font-bold tracking-tight">ScholarPilot</p>
              <p className="text-[11px] text-slate-500">Scholarship workspace</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-sm text-slate-500 sm:inline">Demo profile</span>
            <div className="grid size-9 place-items-center rounded-full bg-indigo-50 text-xs font-semibold text-indigo-700">
              MC
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1440px] px-5 pb-12 pt-8 sm:px-8">
        <section className="mb-7 flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div>
            <div className="mb-2 flex items-center gap-2 text-xs font-medium text-indigo-700">
              <Sparkles className="size-3.5" aria-hidden="true" />
              APPLICATION OVERVIEW
            </div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-[30px]">
              Welcome back, Maya
            </h1>
            <p className="mt-1.5 text-sm text-slate-500">
              Your Meridian Future Leaders Scholarship application is taking shape.
            </p>
          </div>
          <Button className="w-fit rounded-lg bg-indigo-600 px-4 text-white hover:bg-indigo-700">
            <Plus data-icon="inline-start" />
            Add scholarship
          </Button>
        </section>

        <section
          aria-label="Application progress summary"
          className="mb-6 flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:gap-6 sm:px-5"
        >
          <div className="flex items-center gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-700">
              <BadgeCheck className="size-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-semibold">4 of 9 requirements met</p>
              <p className="text-xs text-slate-500">A few more steps to get application-ready</p>
            </div>
          </div>
          <div className="h-px bg-slate-100 sm:h-9 sm:w-px" />
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
            <span className="flex items-center gap-1.5 text-rose-700"><span className="size-2 rounded-full bg-rose-500" />3 missing</span>
            <span className="flex items-center gap-1.5 text-amber-700"><span className="size-2 rounded-full bg-amber-500" />1 at risk</span>
            <span className="flex items-center gap-1.5 text-slate-500"><span className="size-2 rounded-full bg-slate-400" />1 needs review</span>
          </div>
          <div className="hidden min-w-32 flex-1 sm:block">
            <div className="mb-1.5 flex justify-between text-[10px] text-slate-400">
              <span>Overall progress</span><span>44%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full w-[44%] rounded-full bg-indigo-600" />
            </div>
          </div>
        </section>

        <div className="grid items-start gap-5 xl:grid-cols-[1.12fr_0.88fr_0.92fr]">
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <PanelHeading icon={BookOpenCheck} title="Requirements" count="9 total" />
            <div className="divide-y divide-slate-100">
              {requirements.map((requirement) => (
                <div key={requirement.label} className="flex items-start justify-between gap-3 px-5 py-3.5">
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-slate-800">{requirement.label}</p>
                    <p className="mt-1 text-[11px] text-slate-500">{requirement.detail}</p>
                  </div>
                  <StatusPill status={requirement.status} />
                </div>
              ))}
            </div>
            <button className="flex w-full items-center justify-between border-t border-slate-100 px-5 py-3.5 text-xs font-medium text-indigo-700 hover:bg-slate-50">
              View scholarship requirements
              <ChevronRight className="size-4" aria-hidden="true" />
            </button>
          </section>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <PanelHeading icon={FileText} title="Documents" count="3 uploaded" />
            <div className="space-y-3 p-4">
              {documents.map(({ name, meta, icon: Icon }) => (
                <div key={name} className="flex items-center gap-3 rounded-lg border border-slate-100 p-3">
                  <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-indigo-50 text-indigo-700">
                    <Icon className="size-[17px]" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-slate-800">{name}</p>
                    <p className="mt-1 text-[10px] text-slate-500">{meta}</p>
                  </div>
                  <ArrowUpRight className="size-4 shrink-0 text-slate-400" aria-hidden="true" />
                </div>
              ))}
              <button className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 py-3 text-xs font-medium text-slate-600 transition hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-700">
                <Upload className="size-4" aria-hidden="true" />
                Upload a document
              </button>
            </div>

            <div className="mx-4 mb-4 rounded-lg bg-indigo-50/70 p-3.5">
              <div className="flex items-start gap-2.5">
                <Sparkles className="mt-0.5 size-4 shrink-0 text-indigo-600" aria-hidden="true" />
                <div>
                  <p className="text-xs font-semibold text-indigo-950">Document check complete</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-indigo-800/80">
                    We found 3 documents that match this scholarship&apos;s requirements.
                  </p>
                </div>
              </div>
            </div>

            <div className="border-t border-slate-100 p-4">
              <div className="mb-3 flex items-center gap-2">
                <FileText className="size-4 text-slate-500" aria-hidden="true" />
                <h3 className="text-xs font-semibold">Drafts for your review</h3>
                <span className="ml-auto rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700">1 awaiting you</span>
              </div>
              <div className="rounded-lg border border-slate-100 p-3">
                <p className="text-xs font-medium">Personal statement — first draft</p>
                <p className="mt-1 text-[10px] text-slate-500">AI-assisted · You decide what gets used</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" className="h-7 rounded-md bg-indigo-600 px-2.5 text-[11px] text-white hover:bg-indigo-700">Approve</Button>
                  <Button size="sm" variant="outline" className="h-7 rounded-md px-2.5 text-[11px]">Edit</Button>
                  <Button size="sm" variant="outline" className="h-7 rounded-md border-rose-200 px-2.5 text-[11px] text-rose-700 hover:bg-rose-50">Reject</Button>
                </div>
              </div>
            </div>
          </section>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <PanelHeading icon={CalendarDays} title="Timeline" />
            <div className="px-5 pb-5 pt-4">
              <div className="mb-4 rounded-lg bg-slate-50 p-3.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Application deadline</p>
                <p className="mt-1.5 text-sm font-semibold">March 24, 2027</p>
                <p className="mt-1 text-[11px] text-slate-500">102 days remaining</p>
              </div>
              <div className="space-y-0">
                {timeline.map((item, index) => (
                  <div key={item.title} className="relative flex gap-3 pb-5 last:pb-0">
                    {index < timeline.length - 1 && <div className="absolute left-[5px] top-3 h-full w-px bg-slate-200" />}
                    <span className={`relative mt-1 size-[11px] shrink-0 rounded-full border-2 ${item.state === "deadline" ? "border-indigo-600 bg-indigo-600" : "border-slate-300 bg-white"}`} />
                    <div className="flex-1">
                      <p className="text-[10px] font-semibold tracking-wide text-indigo-700">{item.date}</p>
                      <p className="mt-1 text-xs font-medium text-slate-800">{item.title}</p>
                      <p className="mt-1 text-[10px] text-slate-500">{item.hint}</p>
                    </div>
                    {item.state === "review" && <Clock3 className="mt-1 size-4 text-amber-600" aria-hidden="true" />}
                  </div>
                ))}
              </div>
              <button className="mt-5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 py-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50">
                <CalendarDays className="size-3.5" aria-hidden="true" />
                View full plan
              </button>
            </div>
          </section>
        </div>

        <p className="mt-5 flex items-center justify-center gap-1.5 text-[10px] text-slate-400">
          <Clock3 className="size-3" aria-hidden="true" />
          ScholarPilot helps prepare your application. Nothing is submitted without you.
        </p>
      </div>
    </main>
  );
}
