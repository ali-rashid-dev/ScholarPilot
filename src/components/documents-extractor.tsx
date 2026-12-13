"use client";

import {
  useRef,
  useState,
  useTransition,
  type ChangeEvent,
  type DragEvent,
} from "react";
import {
  Check,
  CircleAlert,
  FileText,
  LoaderCircle,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import {
  confirmFactsAction,
  extractFactsAction,
} from "@/app/actions/extractFacts";
import { ALLOWED_FACT_KEYS } from "@/lib/fact-keys";
import type { UploadedExtractedFact } from "@/lib/ai/extract-facts";

type EditableFact = Omit<UploadedExtractedFact, "upload_id"> & {
  upload_id: string | null;
};
type Confidence = EditableFact["confidence"];

interface SelectedFile {
  file: File;
  status: "waiting" | "reading" | "done" | "failed";
  upload_id?: string;
  error?: string;
}

function displayFactValue(value: string | number): string {
  return String(value);
}

function getConfidence(value: string): Confidence | null {
  return value === "high" || value === "medium" || value === "low"
    ? value
    : null;
}

export function DocumentsExtractor() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<SelectedFile[]>([]);
  const [documents, setDocuments] = useState<
    { upload_id: string; filename: string; document_type: string }[]
  >([]);
  const [facts, setFacts] = useState<EditableFact[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [savedCount, setSavedCount] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [extracting, startExtracting] = useTransition();
  const [saving, startSaving] = useTransition();

  function addFiles(fileList: FileList | File[]) {
    const newFiles = Array.from(fileList);
    setError("");
    setSavedCount(null);
    if (files.length + newFiles.length > 6) {
      setError("Upload no more than 6 files at a time.");
      return;
    }

    setFiles((current) => [
      ...current,
      ...newFiles.map((file) => ({ file, status: "waiting" as const })),
    ]);
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files) addFiles(event.target.files);
    event.target.value = "";
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    addFiles(event.dataTransfer.files);
  }

  function updateFact(index: number, changes: Partial<EditableFact>) {
    setFacts((current) =>
      current.map((fact, factIndex) =>
        factIndex === index ? { ...fact, ...changes } : fact,
      ),
    );
    setSavedCount(null);
  }

  function submitFiles() {
    if (files.length === 0) {
      setError("Choose at least one PDF, JPG, or PNG file.");
      return;
    }

    setError("");
    setWarnings([]);
    setFacts([]);
    setDocuments([]);
    setSavedCount(null);
    setFiles((current) =>
      current.map((entry) => ({ ...entry, status: "reading", error: undefined })),
    );
    const formData = new FormData();
    for (const entry of files) {
      formData.append("files", entry.file, entry.file.name);
    }

    startExtracting(async () => {
      const result = await extractFactsAction(formData);
      if (!result.ok) {
        setError(result.error);
        setFiles((current) =>
          current.map((entry) => ({
            ...entry,
            status: "failed",
            error: result.error,
          })),
        );
        return;
      }

      setFacts(result.facts);
      setDocuments(result.documents);
      window.dispatchEvent(
        new CustomEvent("scholarpilot:dashboard-state", {
          detail: {
            hasData: result.documents.length > 0 || result.facts.length > 0,
            documentsCount: result.documents.length,
          },
        }),
      );
      setWarnings(result.warnings);
      setFiles((current) =>
        current.map((entry, index) => {
          const status = result.file_statuses[index];
          return {
            ...entry,
            status: status?.status ?? "failed",
            upload_id: status?.upload_id,
            error: status?.status === "failed" ? status.error : undefined,
          };
        }),
      );
    });
  }

  function addManualFact() {
    setFacts((current) => [
      ...current,
      {
        key: "full_name",
        upload_id: null,
        value: "",
        source_document: "manual",
        expiry_date: null,
        issued_date: null,
        evidence: "",
        confidence: "medium",
      },
    ]);
    setSavedCount(null);
  }

  function confirmFacts() {
    setError("");
    setSavedCount(null);
    startSaving(async () => {
      const result = await confirmFactsAction(
        JSON.stringify(facts),
        JSON.stringify(documents),
      );
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSavedCount(result.savedCount);
      window.dispatchEvent(new Event("scholarpilot:data-updated"));
    });
  }

  const valueGroups = facts.reduce((groups, fact) => {
    const valuesByDocument =
      groups.get(fact.key) ?? new Map<string, Set<string>>();
    const values =
      valuesByDocument.get(fact.upload_id ?? `manual:${fact.source_document}`) ??
      new Set<string>();
    values.add(displayFactValue(fact.value).trim().toLocaleLowerCase());
    valuesByDocument.set(fact.upload_id ?? `manual:${fact.source_document}`, values);
    groups.set(fact.key, valuesByDocument);
    return groups;
  }, new Map<string, Map<string, Set<string>>>());
  const sortedFacts = facts
    .map((fact, index) => ({
      fact,
      index,
      conflicting: (() => {
        const valuesByDocument = valueGroups.get(fact.key);
        const distinctValues = new Set(
          [...(valuesByDocument?.values() ?? [])].flatMap((values) => [
            ...values,
          ]),
        );
        return (valuesByDocument?.size ?? 0) > 1 && distinctValues.size > 1;
      })(),
    }))
    .sort(
      (left, right) =>
        Number(right.fact.confidence === "low" || right.conflicting) -
        Number(left.fact.confidence === "low" || left.conflicting),
    );

  return (
    <section className="mb-6 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <FileText className="size-[17px] text-slate-500" aria-hidden="true" />
          <h2 className="text-sm font-semibold tracking-tight text-slate-900">
            Documents
          </h2>
        </div>
        {files.length > 0 && (
          <span className="text-xs text-slate-400">{files.length} selected</span>
        )}
      </div>
      <div className="space-y-4 p-5">
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`rounded-lg border border-dashed p-6 text-center transition ${
            dragging
              ? "border-indigo-400 bg-indigo-50"
              : "border-slate-300 bg-slate-50/70"
          }`}
        >
          <Upload className="mx-auto size-6 text-indigo-600" aria-hidden="true" />
          <p className="mt-2 text-sm font-medium text-slate-800">
            Drag and drop student documents
          </p>
          <p className="mt-1 text-xs text-slate-500">
            PDF, JPG, or PNG · Up to 10 MB each · Maximum 6 files
          </p>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="mt-3 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Browse files
          </button>
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            multiple
            onChange={handleFileChange}
            className="sr-only"
          />
        </div>

        {files.length > 0 && (
          <div className="space-y-2">
            {files.map(({ file, status, upload_id, error: fileError }, index) => (
              <div
                key={`${file.name}-${file.size}-${file.lastModified}-${index}`}
                className="flex items-center gap-3 rounded-lg border border-slate-100 px-3 py-2"
              >
                <FileText className="size-4 shrink-0 text-slate-400" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-slate-800">
                    {file.name}
                  </p>
                  {fileError && (
                    <p className="mt-0.5 text-[10px] text-rose-700">
                      {fileError}
                    </p>
                  )}
                </div>
                <span
                  className={`inline-flex items-center gap-1 text-[10px] font-medium capitalize ${
                    status === "failed"
                      ? "text-rose-700"
                      : status === "done"
                        ? "text-emerald-700"
                        : status === "reading"
                          ? "text-indigo-700"
                          : "text-slate-500"
                  }`}
                >
                  {status === "reading" && (
                    <LoaderCircle className="size-3 animate-spin" />
                  )}
                  {status === "done" && <Check className="size-3" />}
                  {status === "failed" && <CircleAlert className="size-3" />}
                  {status === "waiting" ? "waiting" : status}
                </span>
                <button
                  type="button"
                  aria-label={`Remove ${file.name}`}
                  disabled={extracting}
                  onClick={() => {
                    setFiles((current) =>
                      current.filter((_, fileIndex) => fileIndex !== index),
                    );
                    if (upload_id) {
                      setDocuments((current) =>
                        current.filter((document) => document.upload_id !== upload_id),
                      );
                      setFacts((current) =>
                        current.filter((fact) => fact.upload_id !== upload_id),
                      );
                    }
                    setSavedCount(null);
                  }}
                  className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={submitFiles}
              disabled={extracting}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {extracting && <LoaderCircle className="size-4 animate-spin" />}
              {extracting ? "Reading documents..." : "Read documents"}
            </button>
          </div>
        )}

        {extracting && (
          <div className="paper-skeleton-list" role="status" aria-label="Reading documents">
            {Array.from({ length: 2 }, (_, index) => (
              <div className="paper-skeleton" key={index} />
            ))}
          </div>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
          >
            {error}
          </p>
        )}
        {warnings.length > 0 && (
          <ul className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {warnings.map((warning, index) => (
              <li key={`${warning}-${index}`} className="flex items-start gap-2">
                <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                {warning}
              </li>
            ))}
          </ul>
        )}

        {(facts.length > 0 || documents.length > 0) && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Review extracted facts and documents
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Nothing is saved or sent to the checker until you confirm.
                </p>
              </div>
              <button
                type="button"
                onClick={addManualFact}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Plus className="size-3.5" />
                Add fact manually
              </button>
            </div>

            {documents.length > 0 && (
              <ul className="space-y-1 text-xs text-slate-600">
                {documents.map((document) => (
                  <li key={document.upload_id}>
                    {document.filename} ({document.document_type})
                  </li>
                ))}
              </ul>
            )}

            {facts.length > 0 && (
            <div className="facts-table-wrap overflow-x-auto rounded-lg border border-slate-100">
              <table className="facts-table w-full min-w-[1050px] border-collapse text-left text-xs">
                <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">Key</th>
                    <th className="px-3 py-2.5">Value</th>
                    <th className="px-3 py-2.5">Expiry date</th>
                    <th className="px-3 py-2.5">Source file</th>
                    <th className="w-[30%] px-3 py-2.5">Evidence</th>
                    <th className="px-3 py-2.5">Confidence</th>
                    <th className="px-3 py-2.5">
                      <span className="sr-only">Delete</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sortedFacts.map(({ fact, index, conflicting }) => {
                    const highlighted =
                      fact.confidence === "low" || conflicting;
                    return (
                      <tr
                        key={`${fact.upload_id ?? "manual"}-${fact.key}-${index}`}
                        className={
                          highlighted ? "bg-amber-50/70 align-top" : "align-top"
                        }
                      >
                        <td className="px-3 py-3">
                          <select
                            aria-label="Fact key"
                            value={fact.key}
                            onChange={(event) =>
                              updateFact(index, { key: event.target.value })
                            }
                            className="w-48 rounded border border-slate-200 bg-white px-2 py-1.5"
                          >
                            {ALLOWED_FACT_KEYS.map((key) => (
                              <option key={key} value={key}>
                                {key}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-3 py-3">
                          <input
                            aria-label="Fact value"
                            value={displayFactValue(fact.value)}
                            onChange={(event) =>
                              updateFact(index, { value: event.target.value })
                            }
                            className="w-36 rounded border border-slate-200 bg-white px-2 py-1.5"
                          />
                        </td>
                        <td className="px-3 py-3">
                          <input
                            aria-label="Fact expiry date"
                            type="date"
                            value={fact.expiry_date ?? ""}
                            onChange={(event) =>
                              updateFact(index, {
                                expiry_date: event.target.value || null,
                              })
                            }
                            className="w-36 rounded border border-slate-200 bg-white px-2 py-1.5"
                          />
                        </td>
                        <td className="px-3 py-3">
                          <input
                            aria-label="Source file"
                            value={fact.source_document}
                            maxLength={255}
                            onChange={(event) =>
                              updateFact(index, {
                                source_document: event.target.value,
                              })
                            }
                            className="w-40 rounded border border-slate-200 bg-white px-2 py-1.5"
                          />
                        </td>
                        <td className="px-3 py-3">
                          <textarea
                            aria-label="Fact evidence"
                            value={fact.evidence}
                            rows={3}
                            maxLength={20_000}
                            onChange={(event) =>
                              updateFact(index, { evidence: event.target.value })
                            }
                            className="w-full min-w-64 rounded border border-slate-200 bg-white px-2 py-1.5 text-slate-700"
                          />
                        </td>
                        <td className="px-3 py-3">
                          <select
                            aria-label="Fact confidence"
                            value={fact.confidence}
                            onChange={(event) => {
                              const confidence = getConfidence(
                                event.target.value,
                              );
                              if (confidence) {
                                updateFact(index, { confidence });
                              }
                            }}
                            className={`rounded border px-2 py-1.5 ${
                              highlighted
                                ? "border-amber-300 bg-amber-100 text-amber-900"
                                : "border-slate-200 bg-white"
                            }`}
                          >
                            {(["high", "medium", "low"] as const).map(
                              (confidence) => (
                                <option key={confidence} value={confidence}>
                                  {confidence}
                                </option>
                              ),
                            )}
                          </select>
                          {conflicting && (
                            <span className="mt-1 block text-[10px] font-medium text-amber-800">
                              Conflicting value
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <button
                            type="button"
                            aria-label={`Delete ${fact.key}`}
                            onClick={() => {
                              setFacts((current) =>
                                current.filter(
                                  (_, factIndex) => factIndex !== index,
                                ),
                              );
                              setSavedCount(null);
                            }}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={confirmFacts}
                disabled={saving || (facts.length === 0 && documents.length === 0)}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving && <LoaderCircle className="size-4 animate-spin" />}
                {saving
                  ? "Saving confirmation..."
                  : facts.length > 0
                    ? "Confirm facts"
                    : "Confirm documents"}
              </button>
              {savedCount !== null && (
                <p role="status" className="text-xs font-medium text-emerald-700">
                  {savedCount} {savedCount === 1 ? "fact" : "facts"} saved.
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
