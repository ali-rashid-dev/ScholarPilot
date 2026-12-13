import {
  Clock3,
  GraduationCap,
  Plus,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DocumentsExtractor } from "@/components/documents-extractor";
import { CheckerDashboard } from "@/components/checker-dashboard";
import { PlannerTimeline } from "@/components/planner-timeline";
import { RequirementsExtractor } from "@/components/requirements-extractor";
import { DraftsPanel } from "@/components/drafts-panel";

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
            <a href="/audit" className="text-xs font-medium text-slate-600 hover:text-indigo-700">
              Audit log
            </a>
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

        <RequirementsExtractor />
        <DocumentsExtractor />

        <div className="grid items-start gap-5 xl:grid-cols-2">
          <CheckerDashboard />
          <PlannerTimeline />
        </div>
        <div className="mt-5">
          <DraftsPanel />
        </div>

        <p className="mt-5 flex items-center justify-center gap-1.5 text-[10px] text-slate-400">
          <Clock3 className="size-3" aria-hidden="true" />
          ScholarPilot helps prepare your application. Nothing is submitted without you.
        </p>
      </div>
    </main>
  );
}
