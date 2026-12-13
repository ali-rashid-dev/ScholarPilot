"use client";

import { useState } from "react";
import Link from "next/link";
import type { AuditRecord } from "@/lib/audit";

function formatTime(value: string): string {
  return new Date(value).toLocaleString();
}

export function AuditViewer({
  events,
  chainValid,
  brokenAt,
}: {
  events: AuditRecord[];
  chainValid: boolean;
  brokenAt: number | null;
}) {
  const [exportError, setExportError] = useState("");

  function exportJson() {
    try {
      const contents = JSON.stringify(events, null, 2);
      const url = URL.createObjectURL(
        new Blob([contents], { type: "application/json;charset=utf-8" }),
      );
      const link = window.document.createElement("a");
      link.href = url;
      link.download = "scholarpilot-audit.json";
      link.click();
      URL.revokeObjectURL(url);
      setExportError("");
    } catch {
      setExportError("The audit log could not be exported.");
    }
  }

  return (
    <main className="mx-auto min-h-screen max-w-6xl px-5 py-8 text-slate-900 sm:px-8">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/" className="text-xs font-medium text-indigo-700 hover:underline">
            Back to application
          </Link>
          <h1 className="mt-2 text-2xl font-semibold">Audit log</h1>
          <p className="mt-1 text-sm text-slate-500">
            Append-only record of preparation and human decisions.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
              chainValid
                ? "bg-emerald-50 text-emerald-700"
                : "bg-rose-50 text-rose-700"
            }`}
          >
            {chainValid ? "Chain verified" : `Chain broken at #${brokenAt}`}
          </span>
          <button
            type="button"
            onClick={exportJson}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Export JSON
          </button>
        </div>
      </header>

      <p className="mb-4 text-[11px] text-slate-500">
        Legacy events recorded before tamper-evident logging are shown but are not part of the verified chain.
      </p>
      {exportError && (
        <p role="alert" className="mb-4 rounded-lg bg-rose-50 p-3 text-xs text-rose-800">
          {exportError}
        </p>
      )}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full min-w-[720px] text-left text-xs">
          <thead className="border-b border-slate-100 bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Seq</th>
              <th className="px-4 py-3">Time</th>
              <th className="px-4 py-3">Actor</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Summary</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {events.map((event) => (
              <tr key={event.seq}>
                <td className="px-4 py-3 font-mono text-slate-500">{event.seq}</td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                  {formatTime(event.timestamp)}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-full px-2 py-1 text-[10px] font-semibold ${
                      event.actor === "human"
                        ? "bg-indigo-50 text-indigo-700"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {event.actor}
                  </span>
                </td>
                <td className="px-4 py-3 font-medium text-slate-700">
                  {event.action}
                </td>
                <td className="px-4 py-3 text-slate-600">{event.summary}</td>
              </tr>
            ))}
            {events.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                  No audit events have been recorded yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </main>
  );
}
