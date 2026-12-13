import {
  addDays,
  differenceInDays,
  format,
  isBefore,
  isValid,
  parseISO,
  startOfDay,
} from "date-fns";
import { BUFFER_DAYS, FINAL_REVIEW_DAYS, LEAD_TIMES } from "@/lib/lead-times";
import type {
  CheckResult,
  Plan,
  Requirement,
  Task,
} from "@/lib/schemas";

type RequirementTask = Task & { requirement_id: string };
type LeadOverrides = Readonly<Record<string, number>>;

function parseDate(value: string): Date {
  const parsed = parseISO(value);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !isValid(parsed) ||
    format(parsed, "yyyy-MM-dd") !== value
  ) {
    throw new RangeError(`Expected a valid ISO date, received "${value}".`);
  }
  return parsed;
}

function normalized(value: string): string {
  return value.toLocaleLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}

function getLeadTime(requirement: Requirement, status: CheckResult["status"]): number {
  if (status === "unclear") return LEAD_TIMES.default_unclear;

  const searchable = normalized(
    `${requirement.id} ${requirement.label} ${requirement.document_type ?? ""} ${requirement.fact_key ?? ""} ${requirement.source_quote}`,
  );
  if (
    requirement.fact_key === "recommendation_letters_count" ||
    searchable.includes("recommendation letter") ||
    searchable.includes("reference letter")
  ) {
    return LEAD_TIMES.recommendation_letter;
  }
  if (searchable.includes("ielts")) return LEAD_TIMES.ielts;
  if (searchable.includes("toefl")) return LEAD_TIMES.toefl;
  if (searchable.includes("passport")) return LEAD_TIMES.passport_expiry;
  if (searchable.includes("attestation") || searchable.includes("notary")) {
    return LEAD_TIMES.attestation;
  }
  if (searchable.includes("degree certificate")) return LEAD_TIMES.degree_certificate;
  if (searchable.includes("transcript")) return LEAD_TIMES.transcript;
  if (searchable.includes("curriculum vitae") || /\bcv\b/.test(searchable)) {
    return LEAD_TIMES.cv;
  }
  if (
    searchable.includes("statement of purpose") ||
    /\bsop\b/.test(searchable)
  ) {
    return LEAD_TIMES.sop;
  }
  if (searchable.includes("essay") || searchable.includes("personal statement")) {
    return LEAD_TIMES.essay;
  }
  return requirement.type === "document"
    ? LEAD_TIMES.default_missing_document
    : LEAD_TIMES.default_unclear;
}

function getActionHint(requirement: Requirement): string {
  const searchable = normalized(
    `${requirement.id} ${requirement.label} ${requirement.document_type ?? ""} ${requirement.fact_key ?? ""}`,
  );
  if (searchable.includes("recommendation") || searchable.includes("reference letter")) {
    return "Ask your recommender and share the program requirements.";
  }
  if (searchable.includes("ielts")) {
    return "Check IELTS test dates in your city and book the earliest suitable slot.";
  }
  if (searchable.includes("toefl")) {
    return "Check TOEFL test dates and book the earliest suitable slot.";
  }
  if (searchable.includes("passport")) {
    return "Check your passport validity and ask the issuing authority about renewal if needed.";
  }
  if (searchable.includes("attestation") || searchable.includes("notary")) {
    return "Confirm the attestation steps with the relevant university or authority.";
  }
  if (searchable.includes("transcript") || searchable.includes("degree certificate")) {
    return "Contact your university to request the required document.";
  }
  if (searchable.includes("curriculum vitae") || /\bcv\b/.test(searchable)) {
    return "Update your CV and check that it includes the requested information.";
  }
  if (searchable.includes("essay") || searchable.includes("personal statement") || searchable.includes("sop")) {
    return "Draft the statement and compare it with the program instructions.";
  }
  return requirement.type === "document"
    ? "Confirm the required document and request or prepare it."
    : "Review this requirement and confirm what action is needed.";
}

function classifyStatus(daysAvailable: number): Task["status"] {
  if (daysAvailable < 0) return "impossible";
  if (daysAvailable <= BUFFER_DAYS) return "tight";
  return "on_track";
}

function statusRank(status: Task["status"]): number {
  return status === "impossible" ? 0 : status === "tight" ? 1 : 2;
}

function buildReason(
  task: RequirementTask,
  chainImpossible: boolean,
): string {
  if (chainImpossible) {
    return "Its prerequisite chain no longer fits the schedule, so completion is very unlikely with the usual lead times.";
  }
  const estimate = `${task.title} needs about ${task.lead_days} days`;
  if (task.status === "impossible") {
    return `${estimate}; you would have had to start by ${task.start_by}, which has already passed, so completion is very unlikely with the usual lead time.`;
  }
  return `${estimate}; start by ${task.start_by} to leave time before the deadline.`;
}

function statusForStart(startBy: string, today: string): Task["status"] {
  const daysAvailable = differenceInDays(
    startOfDay(parseDate(startBy)),
    startOfDay(parseDate(today)),
  );
  return classifyStatus(daysAvailable);
}

export function buildPlan(
  requirements: Requirement[],
  checkResults: CheckResult[],
  deadline: string,
  today: string,
  leadTimeOverrides: LeadOverrides = {},
): Plan {
  const deadlineDate = parseDate(deadline);
  const todayDate = parseDate(today);
  const resultsById = new Map(
    checkResults.map((result) => [result.requirement_id, result]),
  );
  if (isBefore(startOfDay(deadlineDate), startOfDay(todayDate))) {
    const blockingTask: Task = {
      id: "deadline-passed",
      requirement_id: null,
      title: "Deadline has passed",
      start_by: format(todayDate, "yyyy-MM-dd"),
      due_by: format(deadlineDate, "yyyy-MM-dd"),
      lead_days: 0,
      status: "impossible",
      priority: "mandatory",
      depends_on: [],
      reason: `The application deadline ${format(deadlineDate, "yyyy-MM-dd")} has passed; submitting now is very unlikely to be possible.`,
      action_hint: "Contact the program to ask whether late applications or another intake are available.",
    };
    return {
      deadline: format(deadlineDate, "yyyy-MM-dd"),
      today: format(todayDate, "yyyy-MM-dd"),
      tasks: [blockingTask],
    };
  }

  const tasks: RequirementTask[] = requirements.flatMap((requirement) => {
    const result = resultsById.get(requirement.id);
    const status = result?.status ?? "unclear";
    if (status === "met") return [];

    const id = `task-${requirement.id}`;
    const defaultLead = getLeadTime(requirement, status);
    const leadDays = leadTimeOverrides[id] ?? defaultLead;
    if (!Number.isInteger(leadDays) || leadDays < 0 || leadDays > 3650) {
      throw new RangeError(`Invalid lead time for task "${id}".`);
    }
    return [{
      id,
      requirement_id: requirement.id,
      title: requirement.label,
      start_by: "",
      due_by: "",
      lead_days: leadDays,
      status: "on_track",
      priority: requirement.mandatory ? "mandatory" : "optional",
      depends_on: [],
      reason: "",
      action_hint: getActionHint(requirement),
    }];
  });

  const taskByRequirement = new Map(
    tasks.map((task) => [task.requirement_id, task]),
  );

  for (const task of tasks) {
    const requirement = requirements.find((item) => item.id === task.requirement_id);
    if (!requirement) continue;
    const searchable = normalized(
      `${requirement.label} ${requirement.document_type ?? ""} ${requirement.source_quote} ${requirement.id}`,
    );
    if (!searchable.includes("attestation") && !searchable.includes("notary")) {
      continue;
    }
    const documentTypes = new Set(
      ["transcript", "degree certificate"].filter((documentName) =>
        searchable.includes(documentName),
      ),
    );
    for (const documentRequirement of requirements) {
      const documentTask = taskByRequirement.get(documentRequirement.id);
      if (
        !documentTask ||
        documentRequirement.id === requirement.id ||
        documentRequirement.type !== "document"
      ) continue;
      const docSearch = normalized(
        `${documentRequirement.label} ${documentRequirement.document_type ?? ""} ${documentRequirement.id}`,
      );
      if ([...documentTypes].some((documentName) => docSearch.includes(documentName))) {
        task.depends_on.push(documentTask.id);
      }
    }
  }

  const deadlineFormat = format(deadlineDate, "yyyy-MM-dd");
  const dueByDeadline = format(addDays(deadlineDate, -BUFFER_DAYS), "yyyy-MM-dd");
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const scheduledDueBy = new Map<string, Date>();
  const scheduling = new Set<string>();

  function scheduleTask(taskId: string, requestedDueBy: Date): void {
    const task = taskById.get(taskId);
    if (!task) return;
    if (scheduling.has(taskId)) {
      throw new Error("The task dependency graph contains a cycle.");
    }
    const currentDueBy = scheduledDueBy.get(taskId);
    if (currentDueBy && !isBefore(requestedDueBy, currentDueBy)) return;
    scheduledDueBy.set(taskId, requestedDueBy);
    task.due_by = format(requestedDueBy, "yyyy-MM-dd");
    const startBy = addDays(requestedDueBy, -task.lead_days);
    task.start_by = format(startBy, "yyyy-MM-dd");

    scheduling.add(taskId);
    for (const dependencyId of task.depends_on) {
      scheduleTask(dependencyId, addDays(startBy, -1));
    }
    scheduling.delete(taskId);
  }

  for (const task of tasks) {
    scheduleTask(task.id, parseDate(dueByDeadline));
  }

  const mandatoryTaskIds = tasks
    .filter((task) => task.priority === "mandatory")
    .map((task) => task.id);
  const finalTaskId = "final-review-submit";
  const finalLeadDays = leadTimeOverrides[finalTaskId] ?? FINAL_REVIEW_DAYS;
  if (
    !Number.isInteger(finalLeadDays) ||
    finalLeadDays < 0 ||
    finalLeadDays > 3650
  ) {
    throw new RangeError("Invalid lead time for the final review task.");
  }
  const finalDueBy = addDays(deadlineDate, -FINAL_REVIEW_DAYS);
  const finalStartBy = addDays(
    finalDueBy,
    -Math.max(0, finalLeadDays - FINAL_REVIEW_DAYS),
  );
  const finalTask: Task = {
    id: finalTaskId,
    requirement_id: null,
    title: "Review everything and submit manually",
    start_by: format(finalStartBy, "yyyy-MM-dd"),
    due_by: format(finalDueBy, "yyyy-MM-dd"),
    lead_days: finalLeadDays,
    status: statusForStart(format(finalStartBy, "yyyy-MM-dd"), format(todayDate, "yyyy-MM-dd")),
    priority: "mandatory",
    depends_on: mandatoryTaskIds,
    reason: `Set aside about ${finalLeadDays} days for final review and complete this step by ${format(finalDueBy, "yyyy-MM-dd")}.`,
    action_hint: "Review the full application and submit it yourself; ScholarPilot never submits for you.",
  };
  for (const dependencyId of finalTask.depends_on) {
    scheduleTask(dependencyId, addDays(finalStartBy, -1));
  }

  const chainById = new Map(tasks.map((task) => [task.id, task]));
  const impossibleIds = new Set(
    tasks
      .filter((task) => statusForStart(task.start_by, format(todayDate, "yyyy-MM-dd")) === "impossible")
      .map((task) => task.id),
  );
  const queue = [...impossibleIds];
  while (queue.length) {
    const currentId = queue.shift();
    if (!currentId) continue;
    const current = chainById.get(currentId);
    if (!current) continue;
    for (const related of tasks) {
      if (
        (current.depends_on.includes(related.id) ||
          related.depends_on.includes(current.id)) &&
        !impossibleIds.has(related.id)
      ) {
        impossibleIds.add(related.id);
        queue.push(related.id);
      }
    }
  }

  for (const task of tasks) {
    task.status = impossibleIds.has(task.id)
      ? "impossible"
      : statusForStart(task.start_by, format(todayDate, "yyyy-MM-dd"));
    task.reason = buildReason(
      task,
      impossibleIds.has(task.id) &&
        statusForStart(task.start_by, format(todayDate, "yyyy-MM-dd")) !== "impossible",
    );
  }
  const mandatoryPrerequisiteImpossible = finalTask.depends_on.some((taskId) =>
    impossibleIds.has(taskId),
  );
  finalTask.status = mandatoryPrerequisiteImpossible
    ? "impossible"
    : statusForStart(
    finalTask.start_by,
    format(todayDate, "yyyy-MM-dd"),
  );
  finalTask.reason = mandatoryPrerequisiteImpossible
    ? "Some mandatory prerequisites no longer fit the schedule, so final review and submission are very unlikely with usual lead times."
    : `Set aside about ${finalLeadDays} days for final review and complete this step by ${finalTask.due_by}.`;

  const finalPlanTasks: Task[] = [...tasks, finalTask].sort((a, b) => {
    if (a.status !== b.status) return statusRank(a.status) - statusRank(b.status);
    if (a.priority !== b.priority) {
      return a.priority === "mandatory" ? -1 : 1;
    }
    return a.start_by.localeCompare(b.start_by) || a.id.localeCompare(b.id);
  });

  return {
    deadline: deadlineFormat,
    today: format(todayDate, "yyyy-MM-dd"),
    tasks: finalPlanTasks,
  };
}

export interface PlanSummary {
  total: number;
  impossible: number;
  tight: number;
  on_track: number;
  can_submit_on_time: boolean;
  headline: string;
}

export function summarizePlan(plan: Plan): PlanSummary {
  const impossible = plan.tasks.filter((task) => task.status === "impossible").length;
  const tight = plan.tasks.filter((task) => task.status === "tight").length;
  const onTrack = plan.tasks.filter((task) => task.status === "on_track").length;
  const mandatoryImpossible = plan.tasks.filter(
    (task) => task.priority === "mandatory" && task.status === "impossible",
  ).length;
  const optionalImpossible = impossible - mandatoryImpossible;

  let headline: string;
  if (mandatoryImpossible > 0) {
    headline = `${mandatoryImpossible} mandatory item${mandatoryImpossible === 1 ? "" : "s"} are very unlikely to be finished with usual lead times. Ask the program about an extension or consider the next intake.`;
  } else if (optionalImpossible > 0) {
    headline = "Mandatory items fit the usual lead times; optional items may be very unlikely to finish before the deadline.";
  } else {
    headline = "Your plan fits the usual lead times. Review each estimate and submit manually.";
  }

  return {
    total: plan.tasks.length,
    impossible,
    tight,
    on_track: onTrack,
    can_submit_on_time: mandatoryImpossible === 0,
    headline,
  };
}
