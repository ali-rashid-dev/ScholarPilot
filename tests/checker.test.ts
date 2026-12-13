import { describe, expect, it } from "vitest";
import { checkRequirement, runChecks } from "@/lib/checker";
import type { Requirement, StudentFact } from "@/lib/schemas";

const asOf = new Date("2026-03-01T00:00:00.000Z");
const makeRequirement = (
  overrides: Partial<Requirement> = {},
): Requirement => ({
  id: "document",
  label: "Transcript",
  type: "document",
  mandatory: true,
  threshold: null,
  source_quote: "Provide an official transcript.",
  ...overrides,
});
const makeFact = (overrides: Partial<StudentFact> = {}): StudentFact => ({
  key: "Transcript",
  value: "Official transcript",
  source_document: "transcript.pdf",
  expiry_date: null,
  ...overrides,
});

describe("deterministic requirement checker", () => {
  it("accepts a passport valid at least six months after the deadline", () => {
    const result = checkRequirement(
      makeRequirement({ id: "passport", label: "Passport validity" }),
      [makeFact({ key: "passport", expiry_date: "2026-10-01" })],
      { asOf, deadline: "2026-04-01" },
    );

    expect(result.status).toBe("met");
  });

  it("flags a passport expiring within six months of the deadline", () => {
    const result = checkRequirement(
      makeRequirement({ id: "passport", label: "Passport validity" }),
      [makeFact({ key: "passport", expiry_date: "2026-09-30" })],
      { asOf, deadline: "2026-04-01" },
    );

    expect(result.status).toBe("expired");
  });

  it("flags an IELTS result older than two years", () => {
    const result = checkRequirement(
      makeRequirement({
        id: "ielts",
        label: "IELTS score",
        type: "score",
        threshold: { operator: ">=", value: 6.5, unit: null },
      }),
      [makeFact({ key: "IELTS", value: "7.0", issued_date: "2023-02-28" })],
      { asOf },
    );

    expect(result.status).toBe("expired");
  });

  it("accepts an IELTS result that is exactly two years old", () => {
    const result = checkRequirement(
      makeRequirement({
        id: "ielts",
        label: "IELTS score",
        type: "score",
        threshold: { operator: ">=", value: 6.5, unit: null },
      }),
      [makeFact({ key: "IELTS", value: "7.0", issued_date: "2024-03-01" })],
      { asOf },
    );

    expect(result.status).toBe("met");
  });

  it("accepts a CGPA exactly at the minimum threshold", () => {
    const result = checkRequirement(
      makeRequirement({
        id: "cgpa",
        label: "CGPA",
        type: "score",
        threshold: { operator: ">=", value: 3.5, unit: null },
      }),
      [makeFact({ key: "CGPA", value: "3.5" })],
      { asOf },
    );

    expect(result.status).toBe("met");
  });

  it("normalizes decimal-comma score thresholds", () => {
    const result = checkRequirement(
      makeRequirement({
        id: "ielts",
        label: "IELTS score",
        type: "score",
        threshold: { operator: ">=", value: "6,5", unit: null },
      }),
      [makeFact({ key: "IELTS", value: "6.5" })],
      { asOf },
    );

    expect(result.status).toBe("met");
  });

  it("does not partially parse invalid threshold text", () => {
    const result = checkRequirement(
      makeRequirement({
        id: "ielts",
        label: "IELTS score",
        type: "score",
        threshold: { operator: ">=", value: "6.5 minimum", unit: null },
      }),
      [makeFact({ key: "IELTS", value: "7.0" })],
      { asOf },
    );

    expect(result.status).toBe("unclear");
  });

  it("reports missing required facts and checks lists deterministically", () => {
    const requirement = makeRequirement();

    expect(checkRequirement(requirement, [], { asOf }).status).toBe("missing");
    expect(runChecks([requirement], [makeFact()], { asOf })).toEqual([
      expect.objectContaining({ requirement_id: "document", status: "met" }),
    ]);
  });
});
