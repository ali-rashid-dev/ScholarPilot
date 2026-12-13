import { describe, expect, it } from "vitest";
import { exportIcs } from "@/lib/ics";
import { buildPlan, summarizePlan } from "@/lib/planner";
import type { CheckResult, Requirement } from "@/lib/schemas";

const today = "2027-01-01";
const deadline = "2027-03-15";

function requirement(overrides: Partial<Requirement> = {}): Requirement {
  return {
    id: "transcript",
    label: "Official transcript",
    type: "document",
    mandatory: true,
    fact_key: null,
    document_type: "transcript",
    threshold: null,
    source_quote: "Provide an official transcript.",
    ...overrides,
  };
}

function result(
  requirementId: string,
  status: CheckResult["status"],
  mandatory = true,
): CheckResult {
  return {
    requirement_id: requirementId,
    status,
    reason: `Requirement is ${status}.`,
    fact_key: null,
    mandatory,
  };
}

function findTask(
  requirements: Requirement[],
  results: CheckResult[],
  requirementId: string,
  planDeadline = deadline,
  planToday = today,
) {
  return buildPlan(requirements, results, planDeadline, planToday).tasks.find(
    (task) => task.requirement_id === requirementId,
  );
}

describe("deadline planner", () => {
  it("calculates start_by as deadline minus lead time and buffer", () => {
    const task = findTask(
      [
        requirement({
          id: "cv",
          label: "CV",
          document_type: "cv",
          source_quote: "Provide a current CV.",
        }),
      ],
      [result("cv", "missing")],
      "cv",
    );
    expect(task).toMatchObject({
      lead_days: 3,
      start_by: "2027-03-09",
      due_by: "2027-03-12",
    });
  });

  it("marks a start date in the past impossible", () => {
    const task = findTask(
      [requirement({ label: "Passport renewal", fact_key: "passport_expiry" })],
      [result("transcript", "missing")],
      "transcript",
      "2027-02-01",
      today,
    );
    expect(task?.status).toBe("impossible");
    expect(task?.reason).toContain("very unlikely");
  });

  it("marks a start date two days away tight", () => {
    const task = findTask(
      [
        requirement({
          id: "document",
          label: "Document",
          document_type: "other",
          source_quote: "Provide the document.",
        }),
      ],
      [result("document", "missing")],
      "document",
      "2027-01-13",
      today,
    );
    expect(task?.start_by).toBe("2027-01-03");
    expect(task?.status).toBe("tight");
  });

  it("creates no requirement task for a met requirement", () => {
    const plan = buildPlan(
      [requirement()],
      [result("transcript", "met")],
      deadline,
      today,
    );
    expect(plan.tasks.some((task) => task.requirement_id === "transcript")).toBe(
      false,
    );
  });

  it("uses the one-day estimate for an unclear item", () => {
    const task = findTask(
      [requirement({ type: "eligibility", document_type: null, label: "Eligibility confirmation" })],
      [result("transcript", "unclear")],
      "transcript",
    );
    expect(task?.lead_days).toBe(1);
    expect(task?.start_by).toBe("2027-03-11");
  });

  it("marks optional requirements and sorts them after mandatory requirements", () => {
    const mandatory = requirement({ id: "transcript", label: "Transcript" });
    const optional = requirement({
      id: "cv",
      label: "CV",
      document_type: "cv",
      mandatory: false,
    });
    const plan = buildPlan(
      [optional, mandatory],
      [result("cv", "missing", false), result("transcript", "missing")],
      deadline,
      today,
    );
    const requirementTasks = plan.tasks.filter((task) => task.requirement_id);
    expect(requirementTasks[0]?.requirement_id).toBe("transcript");
    expect(requirementTasks[1]?.priority).toBe("optional");
  });

  it("schedules an attestation after its transcript prerequisite", () => {
    const transcript = requirement({ id: "transcript", label: "Transcript" });
    const attestation = requirement({
      id: "transcript-attestation",
      label: "Transcript attestation",
      document_type: "attestation",
      source_quote: "The transcript must be attested.",
    });
    const plan = buildPlan(
      [transcript, attestation],
      [
        result("transcript", "missing"),
        result("transcript-attestation", "missing"),
      ],
      deadline,
      today,
    );
    const transcriptTask = plan.tasks.find(
      (task) => task.requirement_id === "transcript",
    );
    const attestationTask = plan.tasks.find(
      (task) => task.requirement_id === "transcript-attestation",
    );
    expect(attestationTask?.depends_on).toContain(transcriptTask?.id);
    expect(transcriptTask?.due_by).toBe("2027-02-25");
    expect(attestationTask?.start_by).toBe("2027-02-26");
    expect(
      (transcriptTask?.due_by ?? "").localeCompare(attestationTask?.start_by ?? ""),
    ).toBeLessThan(0);
  });

  it("marks both tasks in an infeasible attestation chain impossible", () => {
    const transcript = requirement({ id: "transcript", label: "Transcript" });
    const attestation = requirement({
      id: "transcript-attestation",
      label: "Transcript attestation",
      document_type: "attestation",
      source_quote: "The transcript must be attested.",
    });
    const plan = buildPlan(
      [transcript, attestation],
      [
        result("transcript", "missing"),
        result("transcript-attestation", "missing"),
      ],
      "2027-01-31",
      today,
    );
    expect(
      plan.tasks
        .filter((task) => task.requirement_id)
        .map((task) => task.status),
    ).toEqual(["impossible", "impossible"]);
  });

  it("makes the final step depend on every mandatory task", () => {
    const secondRequirement = requirement({
      id: "degree-certificate",
      label: "Degree certificate",
      document_type: "degree_certificate",
    });
    const plan = buildPlan(
      [requirement(), secondRequirement],
      [
        result("transcript", "missing"),
        result("degree-certificate", "missing"),
      ],
      deadline,
      today,
    );
    const finalTask = plan.tasks.find((task) => task.id === "final-review-submit");
    expect(finalTask?.depends_on).toEqual(
      expect.arrayContaining(["task-transcript", "task-degree-certificate"]),
    );
  });

  it("returns one blocking task when the deadline has passed", () => {
    const plan = buildPlan(
      [requirement()],
      [result("transcript", "missing")],
      "2026-12-31",
      today,
    );
    expect(plan.tasks).toHaveLength(1);
    expect(plan.tasks[0]).toMatchObject({
      id: "deadline-passed",
      title: "Deadline has passed",
      status: "impossible",
    });
  });

  it("blocks submission for an impossible mandatory task", () => {
    const plan = buildPlan(
      [requirement({ fact_key: "passport_expiry", label: "Passport renewal" })],
      [result("transcript", "missing")],
      "2027-02-01",
      today,
    );
    expect(summarizePlan(plan).can_submit_on_time).toBe(false);
    expect(
      plan.tasks.find((task) => task.id === "final-review-submit")?.status,
    ).toBe("impossible");
  });

  it("allows on-time submission when only an optional task is impossible", () => {
    const optional = requirement({
      id: "passport",
      label: "Passport renewal",
      fact_key: "passport_expiry",
      mandatory: false,
    });
    const plan = buildPlan(
      [optional],
      [result("passport", "missing", false)],
      "2027-02-01",
      today,
    );
    expect(summarizePlan(plan).can_submit_on_time).toBe(true);
  });

  it("recomputes the schedule when a lead time is edited", () => {
    const requirements = [requirement({ label: "CV", document_type: "cv" })];
    const results = [result("transcript", "missing")];
    const original = buildPlan(requirements, results, deadline, today);
    const edited = buildPlan(requirements, results, deadline, today, {
      "task-transcript": 10,
    });
    expect(edited.tasks.find((task) => task.requirement_id)?.start_by).toBe(
      "2027-03-02",
    );
    expect(edited.tasks.find((task) => task.requirement_id)?.start_by).not.toBe(
      original.tasks.find((task) => task.requirement_id)?.start_by,
    );
  });

  it("summarizes task counts and status totals", () => {
    const plan = buildPlan(
      [requirement()],
      [result("transcript", "missing")],
      deadline,
      today,
    );
    expect(summarizePlan(plan)).toMatchObject({
      total: 2,
      impossible: 0,
      tight: 0,
      on_track: 2,
      can_submit_on_time: true,
    });
  });

  it("exports a stable escaped ICS calendar with CRLF line endings", () => {
    const plan = buildPlan(
      [requirement({ label: "CV, resume" })],
      [result("transcript", "missing")],
      deadline,
      today,
    );
    const calendar = exportIcs(plan, "Program, scholarship");
    expect(calendar.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(calendar).toContain("UID:task-transcript@scholarpilot\r\n");
    expect(calendar).toContain("SUMMARY:Program\\, scholarship: CV\\, resume");
    expect(calendar.endsWith("\r\n")).toBe(true);
    expect(calendar.replace(/\r\n/g, "")).not.toContain("\n");
  });
});
