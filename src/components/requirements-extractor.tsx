"use client";

import { useState, useTransition, type FormEvent } from "react";
import {
  BadgeCheck,
  CalendarDays,
  Check,
  CircleAlert,
  FileCheck2,
  Gauge,
  LoaderCircle,
  Plus,
  Trash2,
} from "lucide-react";
import { extractRequirementsAction } from "@/app/actions/extractRequirements";
import { confirmRequirementsAction } from "@/app/actions/runCheck";
import {
  ALLOWED_FACT_KEYS,
  DOCUMENT_TYPES,
  type VerifiedRequirement,
} from "@/lib/schemas";
import type { ExtractRequirementsResult } from "@/lib/ai/extract-requirements";
import { parseThresholdNumber } from "@/lib/threshold-number";

type SourceType = "paste" | "url" | "pdf";
type RequirementType = VerifiedRequirement["type"];
type ThresholdOperator = NonNullable<
  VerifiedRequirement["threshold"]
>["operator"];

const sourceTabs: { id: SourceType; label: string }[] = [
  { id: "paste", label: "Paste text" },
  { id: "url", label: "URL" },
  { id: "pdf", label: "PDF" },
];

const requirementTypes: RequirementType[] = [
  "document",
  "score",
  "deadline",
  "eligibility",
];

const requirementTypeIcons: Record<RequirementType, typeof FileCheck2> = {
  document: FileCheck2,
  score: Gauge,
  deadline: CalendarDays,
  eligibility: BadgeCheck,
};

const thresholdOperators: ThresholdOperator[] = [
  ">=",
  "<=",
  "=",
  "within_months",
];

function getRequirementType(value: string): RequirementType | null {
  return requirementTypes.find((type) => type === value) ?? null;
}

function getThresholdOperator(value: string): ThresholdOperator | null {
  return thresholdOperators.find((operator) => operator === value) ?? null;
}

export function RequirementsExtractor() {
  const [sourceType, setSourceType] = useState<SourceType>("paste");
  const [result, setResult] = useState<ExtractRequirementsResult | null>(null);
  const [thresholdDrafts, setThresholdDrafts] = useState<
    Record<number, string>
  >({});
  const [pending, startTransition] = useTransition();
  const [savingRequirements, startSavingRequirements] = useTransition();
  const [saveMessage, setSaveMessage] = useState("");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    formData.set("sourceType", sourceType);
    setThresholdDrafts({});
    setSaveMessage("");
    setResult(null);

    startTransition(async () => {
      setResult(await extractRequirementsAction(formData));
    });
  }

  function updateRequirement(
    index: number,
    changes: Partial<VerifiedRequirement>,
  ) {
    setSaveMessage("");
    setResult((current) =>
      current?.ok
        ? {
            ...current,
            requirements: current.requirements.map((requirement, itemIndex) =>
              itemIndex === index
                ? { ...requirement, ...changes }
                : requirement,
            ),
          }
        : current,
    );
  }

  function confirmRequirements() {
    if (!extraction) return;
    setSaveMessage("");
    startSavingRequirements(async () => {
      const response = await confirmRequirementsAction(
        JSON.stringify(extraction.requirements),
        extraction.deadline,
        extraction.program_name,
      );
      if (!response.ok) {
        setSaveMessage(response.error);
        return;
      }
      setSaveMessage(`${response.savedCount} requirements confirmed.`);
      window.dispatchEvent(
        new CustomEvent("scholarpilot:dashboard-state", {
          detail: {
            hasData: true,
            requirementsCount: response.savedCount,
          },
        }),
      );
      window.dispatchEvent(new Event("scholarpilot:data-updated"));
    });
  }

  function updateThreshold(
    index: number,
    changes: Partial<NonNullable<VerifiedRequirement["threshold"]>>,
  ) {
    const requirement = result?.ok ? result.requirements[index] : undefined;
    if (!requirement) return;
    updateRequirement(index, {
      threshold: {
        operator: ">=",
        value: "",
        unit: null,
        ...requirement.threshold,
        ...changes,
      },
    });
  }

  function commitThresholdDraft(index: number) {
    const draft = thresholdDrafts[index];
    if (draft === undefined) return;
    updateThreshold(index, {
      value: parseThresholdNumber(draft) ?? draft,
    });
    setThresholdDrafts((current) => {
      const next = { ...current };
      delete next[index];
      return next;
    });
  }

  function deleteRequirement(index: number) {
    setResult((current) =>
      current?.ok
        ? {
            ...current,
            requirements: current.requirements.filter(
              (_, itemIndex) => itemIndex !== index,
            ),
          }
        : current,
    );
    setThresholdDrafts((current) => {
      const next: Record<number, string> = {};
      for (const [draftIndex, value] of Object.entries(current)) {
        const numericIndex = Number(draftIndex);
        if (numericIndex < index) next[numericIndex] = value;
        if (numericIndex > index) next[numericIndex - 1] = value;
      }
      return next;
    });
  }

  const extraction = result?.ok ? result : null;

  return (
    <section className="mb-6 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 px-5 py-4">
        <h2 className="text-sm font-semibold tracking-tight text-slate-900">
          Extract program requirements
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Add official program information. Review and edit every result before
          using it.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 p-5">
        <input type="hidden" name="sourceType" value={sourceType} />
        <div
          aria-label="Choose a source"
          className="inline-flex rounded-lg bg-slate-100 p-1"
          role="tablist"
        >
          {sourceTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={sourceType === tab.id}
              onClick={() => setSourceType(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                sourceType === tab.id
                  ? "bg-white text-indigo-700 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {sourceType === "paste" && (
          <label className="block text-xs font-medium text-slate-700">
            Official program text
            <textarea
              name="text"
              required
              rows={5}
              maxLength={30_000}
              placeholder="Paste scholarship eligibility and application details..."
              className="mt-1.5 block w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal text-slate-800 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
            />
            <span className="mt-1 block font-normal text-slate-500">
              Up to 30,000 characters.
            </span>
          </label>
        )}

        {sourceType === "url" && (
          <label className="block text-xs font-medium text-slate-700">
            Program page URL
            <input
              name="url"
              type="url"
              required
              placeholder="https://university.edu/scholarships/program"
              className="mt-1.5 block w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal text-slate-800 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
            />
            <span className="mt-1 block font-normal text-slate-500">
              Public web pages only. The page is fetched on the server.
            </span>
          </label>
        )}

        {sourceType === "pdf" && (
          <label className="block text-xs font-medium text-slate-700">
            Program PDF
            <input
              name="file"
              type="file"
              accept="application/pdf,.pdf"
              required
              className="mt-1.5 block w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-indigo-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-indigo-700"
            />
            <span className="mt-1 block font-normal text-slate-500">
              Maximum file size: 10 MB. The PDF is sent directly to Gemini.
            </span>
          </label>
        )}

        <button
          type="submit"
          disabled={pending}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending && <LoaderCircle className="size-4 animate-spin" />}
          {pending ? "Extracting..." : "Extract requirements"}
        </button>
      </form>

      {pending && (
        <div className="paper-skeleton-list" role="status" aria-label="Organizing requirements">
          {Array.from({ length: 3 }, (_, index) => (
            <div className="paper-skeleton" key={index} />
          ))}
        </div>
      )}

      {result && !result.ok && (
        <p
          role="alert"
          className="mx-5 mb-5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
        >
          {result.error}
        </p>
      )}

      {extraction && (
        <div className="border-t border-slate-100">
          <div className="space-y-3 px-5 py-4">
            <label className="block text-xs font-medium text-slate-700">
              Program name
              <input
                value={extraction.program_name}
                onChange={(event) =>
                  setResult((current) =>
                    current?.ok
                      ? { ...current, program_name: event.target.value }
                      : current,
                  )
                }
                className="mt-1 block w-full max-w-xl rounded-md border border-slate-200 px-2.5 py-1.5 text-sm font-normal text-slate-800"
              />
            </label>
            <label className="block max-w-xs text-xs font-medium text-slate-700">
              Application deadline
              <input
                type="date"
                value={extraction.deadline}
                onChange={(event) =>
                  setResult((current) =>
                    current?.ok
                      ? { ...current, deadline: event.target.value }
                      : current,
                  )
                }
                className="mt-1 block w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm font-normal text-slate-800"
              />
            </label>
          </div>

          {extraction.warnings.length > 0 && (
            <ul className="mx-5 mb-4 space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {extraction.warnings.map((warning) => (
                <li key={warning} className="flex items-start gap-2">
                  <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                  {warning}
                </li>
              ))}
            </ul>
          )}

          <div className="requirements-table-wrap requirement-table-wrap border-t border-slate-100">
            <table className="requirement-table w-full min-w-[1050px] border-collapse text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Label / ID</th>
                  <th className="px-3 py-2.5">Type</th>
                  <th className="px-3 py-2.5">Mandatory</th>
                  <th className="px-3 py-2.5">Threshold</th>
                  <th className="w-[30%] px-3 py-2.5">Source quote</th>
                  <th className="px-3 py-2.5">Verified</th>
                  <th className="px-3 py-2.5">
                    <span className="sr-only">Delete</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {extraction.requirements.map((requirement, index) => (
                  <tr
                    key={`${requirement.id}-${index}`}
                    className="align-top"
                    onMouseEnter={() =>
                      window.dispatchEvent(
                        new CustomEvent("scholarpilot:requirement-hover", {
                          detail: requirement.id,
                        }),
                      )
                    }
                    onMouseLeave={() =>
                      window.dispatchEvent(
                        new CustomEvent("scholarpilot:requirement-hover", {
                          detail: null,
                        }),
                      )
                    }
                    onFocus={() =>
                      window.dispatchEvent(
                        new CustomEvent("scholarpilot:requirement-hover", {
                          detail: requirement.id,
                        }),
                      )
                    }
                  >
                    <td className="space-y-1.5 px-3 py-3">
                      <input
                        aria-label="Requirement label"
                        value={requirement.label}
                        onChange={(event) =>
                          updateRequirement(index, {
                            label: event.target.value,
                          })
                        }
                        className="w-48 rounded border border-slate-200 px-2 py-1 font-medium text-slate-800"
                      />
                      <input
                        aria-label="Requirement ID"
                        value={requirement.id}
                        onChange={(event) =>
                          updateRequirement(index, { id: event.target.value })
                        }
                        className="w-48 rounded border border-slate-200 px-2 py-1 font-mono text-[10px] text-slate-500"
                      />
                      <select
                        aria-label="Requirement fact key"
                        value={requirement.fact_key ?? ""}
                        onChange={(event) =>
                          updateRequirement(index, {
                            fact_key:
                              ALLOWED_FACT_KEYS.find(
                                (key) => key === event.target.value,
                              ) ?? null,
                          })
                        }
                        className="w-48 rounded border border-slate-200 bg-white px-2 py-1 text-[10px]"
                      >
                        <option value="">No fact key</option>
                        {ALLOWED_FACT_KEYS.map((key) => (
                          <option key={key} value={key}>
                            {key}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label="Requirement document type"
                        value={requirement.document_type ?? ""}
                        onChange={(event) =>
                          updateRequirement(index, {
                            document_type:
                              DOCUMENT_TYPES.find(
                                (documentType) =>
                                  documentType === event.target.value,
                              ) ?? null,
                          })
                        }
                        className="w-48 rounded border border-slate-200 bg-white px-2 py-1 text-[10px]"
                      >
                        <option value="">No document type</option>
                        {DOCUMENT_TYPES.map((documentType) => (
                          <option key={documentType} value={documentType}>
                            {documentType}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-3">
                      {(() => {
                        const TypeIcon = requirementTypeIcons[requirement.type];
                        return (
                          <span className="inline-flex items-center gap-1.5">
                            <TypeIcon size={14} aria-hidden="true" />
                      <select
                        aria-label="Requirement type"
                        value={requirement.type}
                        onChange={(event) => {
                          const type = getRequirementType(event.target.value);
                          if (type) updateRequirement(index, { type });
                        }}
                        className="rounded border border-slate-200 bg-white px-2 py-1.5"
                      >
                        {requirementTypes.map((type) => (
                          <option key={type} value={type}>
                            {type}
                          </option>
                        ))}
                      </select>
                          </span>
                        );
                      })()}
                    </td>
                    <td className="px-3 py-3">
                      <label className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={requirement.mandatory}
                          onChange={(event) =>
                            updateRequirement(index, {
                              mandatory: event.target.checked,
                            })
                          }
                          className="accent-indigo-600"
                        />
                        {requirement.mandatory ? "Yes" : "No"}
                      </label>
                    </td>
                    <td className="space-y-1.5 px-3 py-3">
                      {requirement.threshold ? (
                        <>
                          <select
                            aria-label="Threshold operator"
                            value={requirement.threshold.operator}
                            onChange={(event) => {
                              const operator = getThresholdOperator(
                                event.target.value,
                              );
                              if (operator) {
                                updateThreshold(index, { operator });
                              }
                            }}
                            className="w-36 rounded border border-slate-200 bg-white px-2 py-1"
                          >
                            {thresholdOperators.map((operator) => (
                              <option key={operator} value={operator}>
                                {operator}
                              </option>
                            ))}
                          </select>
                          <input
                            aria-label="Threshold value"
                            inputMode="decimal"
                            value={
                              thresholdDrafts[index] ??
                              String(requirement.threshold.value)
                            }
                            onChange={(event) =>
                              setThresholdDrafts((current) => ({
                                ...current,
                                [index]: event.target.value,
                              }))
                            }
                            onBlur={() => commitThresholdDraft(index)}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.preventDefault();
                                commitThresholdDraft(index);
                              }
                            }}
                            className="w-36 rounded border border-slate-200 px-2 py-1"
                          />
                          <input
                            aria-label="Threshold unit"
                            value={requirement.threshold.unit ?? ""}
                            onChange={(event) =>
                              updateThreshold(index, {
                                unit: event.target.value || null,
                              })
                            }
                            placeholder="Unit"
                            className="w-36 rounded border border-slate-200 px-2 py-1"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              updateRequirement(index, { threshold: null });
                              setThresholdDrafts((current) => {
                                const next = { ...current };
                                delete next[index];
                                return next;
                              });
                            }}
                            className="block text-[10px] text-slate-500 underline"
                          >
                            Clear threshold
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            updateRequirement(index, {
                              threshold: {
                                operator: ">=",
                                value: "",
                                unit: null,
                              },
                            })
                          }
                          className="inline-flex items-center gap-1 text-indigo-700"
                        >
                          <Plus className="size-3" />
                          Add threshold
                        </button>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <textarea
                        aria-label="Source quote"
                        value={requirement.source_quote}
                        rows={3}
                        onChange={(event) =>
                          updateRequirement(index, {
                            source_quote: event.target.value,
                            verified: false,
                          })
                        }
                        className="w-full min-w-64 rounded border border-slate-200 px-2 py-1.5 text-slate-700"
                      />
                    </td>
                    <td className="px-3 py-3">
                      {requirement.verified ? (
                        <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-medium text-emerald-700">
                          <Check className="size-3" />
                          Verified
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-amber-50 px-2 py-1 text-[10px] font-medium text-amber-800">
                          <CircleAlert className="size-3" />
                          Quote not found
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <button
                        type="button"
                        aria-label={`Delete ${requirement.label}`}
                        onClick={() => deleteRequirement(index)}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-3 px-5 py-3">
            <button
              type="button"
              onClick={confirmRequirements}
              disabled={savingRequirements || extraction.requirements.length === 0}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {savingRequirements ? "Saving requirements..." : "Confirm requirements"}
            </button>
            {saveMessage && (
              <p
                role={saveMessage.includes("confirmed.") ? "status" : "alert"}
                className={`text-xs ${
                  saveMessage.includes("confirmed.")
                    ? "text-emerald-700"
                    : "text-rose-700"
                }`}
              >
                {saveMessage}
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
