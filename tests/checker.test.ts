import { describe, expect, it } from "vitest";
import { checkAll, checkOne, summarize } from "@/lib/checker";
import type { Requirement, StudentFact } from "@/lib/schemas";

const deadline = "2027-03-15";
const today = "2026-12-13";
const makeRequirement = (
  overrides: Partial<Requirement> = {},
): Requirement => ({
  id: "document",
  label: "Transcript",
  type: "document",
  mandatory: true,
  fact_key: null,
  document_type: "transcript",
  threshold: null,
  source_quote: "Provide an official transcript.",
  ...overrides,
});
const makeFact = (overrides: Partial<StudentFact> = {}): StudentFact => ({
  key: "Transcript",
  value: "Official transcript",
  source_document: "transcript.pdf",
  expiry_date: null,
  confidence: "high",
  ...overrides,
});

describe("deterministic requirement checker", () => {
  const scoreRequirement = (overrides: Partial<Requirement> = {}) =>
    makeRequirement({
      id: "cgpa-minimum",
      label: "CGPA",
      type: "score",
      fact_key: "cgpa",
      document_type: null,
      threshold: { operator: ">=", value: 3, unit: "4.0 scale" },
      ...overrides,
    });

  it("marks CGPA exactly at the threshold met", () => {
    const result = checkOne(
      scoreRequirement(),
      [makeFact({ key: "cgpa", value: 3 })],
      [],
      deadline,
      today,
    );
    expect(result.status).toBe("met");
  });

  it("marks low CGPA missing and includes actual and required numbers", () => {
    const result = checkOne(
      scoreRequirement(),
      [makeFact({ key: "cgpa", value: 2.8 })],
      [],
      deadline,
      today,
    );
    expect(result.status).toBe("missing");
    expect(result.reason).toContain("2.8");
    expect(result.reason).toContain("3");
  });

  it("reports a missing score fact as missing", () => {
    expect(checkOne(scoreRequirement(), [], [], deadline, today).status).toBe(
      "missing",
    );
  });

  it("marks IELTS expired when it expires before the deadline", () => {
    const result = checkOne(
      scoreRequirement({
        id: "ielts",
        label: "IELTS",
        fact_key: "ielts_overall",
        threshold: { operator: ">=", value: 6.5, unit: null },
      }),
      [
        makeFact({
          key: "ielts_overall",
          value: 7,
          issued_date: "2025-03-14",
          expiry_date: "2027-03-14",
        }),
      ],
      [],
      deadline,
      today,
    );
    expect(result.status).toBe("expired");
    expect(result.reason).toContain("2027-03-14");
  });

  it("accepts IELTS expiring exactly on the deadline", () => {
    expect(
      checkOne(
        scoreRequirement({
          id: "ielts",
          label: "IELTS",
          fact_key: "ielts_overall",
          threshold: { operator: ">=", value: 6.5, unit: null },
        }),
        [
          makeFact({
            key: "ielts_overall",
            value: 7,
            issued_date: "2025-03-15",
            expiry_date: deadline,
          }),
        ],
        [],
        deadline,
        today,
      ).status,
    ).toBe("met");
  });

  it("accepts a passport valid exactly six months past the deadline", () => {
    expect(
      checkOne(
        makeRequirement({
          id: "passport",
          label: "Passport validity",
          fact_key: "passport_expiry",
          document_type: "passport",
          threshold: { operator: "within_months", value: 6, unit: "months" },
        }),
        [makeFact({ key: "passport_expiry", expiry_date: "2027-09-15" })],
        [{ filename: "passport.pdf", document_type: "passport" }],
        deadline,
        today,
      ).status,
    ).toBe("met");
  });

  it("marks passport validity short by one day expired", () => {
    const result = checkOne(
      makeRequirement({
        id: "passport",
        label: "Passport validity",
        fact_key: "passport_expiry",
        document_type: "passport",
        threshold: { operator: "within_months", value: 6, unit: "months" },
      }),
      [makeFact({ key: "passport_expiry", expiry_date: "2027-09-13" })],
      [{ filename: "passport.pdf", document_type: "passport" }],
      deadline,
      today,
    );
    expect(result.status).toBe("expired");
    expect(result.reason).toContain("Passport expires 2027-09-13");
    expect(result.reason).toContain("valid until 2027-09-15");
  });

  it("reports a low-confidence score as unclear", () => {
    expect(
      checkOne(
        scoreRequirement(),
        [makeFact({ key: "cgpa", confidence: "low" })],
        [],
        deadline,
        today,
      ).status,
    ).toBe("unclear");
  });

  it("reports non-numeric scores as unclear", () => {
    expect(
      checkOne(
        scoreRequirement(),
        [makeFact({ key: "cgpa", value: "about three" })],
        [],
        deadline,
        today,
      ).status,
    ).toBe("unclear");
  });

  it("reports CGPA scale mismatch as unclear", () => {
    expect(
      checkOne(
        scoreRequirement(),
        [
          makeFact({ key: "cgpa", value: 3.2 }),
          makeFact({ key: "cgpa_scale", value: 10 }),
        ],
        [],
        deadline,
        today,
      ).status,
    ).toBe("unclear");
  });

  it("marks a matching uploaded document met", () => {
    expect(
      checkOne(
        makeRequirement(),
        [],
        [{ filename: "transcript.pdf", document_type: "transcript" }],
        deadline,
        today,
      ).status,
    ).toBe("met");
  });

  it("marks an absent uploaded document missing", () => {
    expect(checkOne(makeRequirement(), [], [], deadline, today).status).toBe(
      "missing",
    );
  });

  it("checks recommendation letter thresholds against uploaded documents", () => {
    const requirement = makeRequirement({
      id: "recommendations",
      label: "Two recommendation letters",
      document_type: "recommendation_letter",
      threshold: { operator: ">=", value: 2, unit: "letters" },
    });
    expect(
      checkOne(
        requirement,
        [],
        [
          { filename: "letter-a.pdf", document_type: "recommendation_letter" },
          { filename: "letter-b.pdf", document_type: "recommendation_letter" },
        ],
        deadline,
        today,
      ).status,
    ).toBe("met");
  });

  it("reports a document requirement without document_type unclear", () => {
    expect(
      checkOne(
        makeRequirement({ document_type: null }),
        [],
        [],
        deadline,
        today,
      ).status,
    ).toBe("unclear");
  });

  it("reports a score requirement without fact_key unclear", () => {
    expect(
      checkOne(
        scoreRequirement({ fact_key: null }),
        [makeFact({ key: "cgpa" })],
        [],
        deadline,
        today,
      ).status,
    ).toBe("unclear");
  });

  it("checks nationality by exact normalized equality", () => {
    const result = checkOne(
      makeRequirement({
        id: "nationality",
        label: "Nationality eligibility",
        type: "eligibility",
        fact_key: "nationality",
        document_type: null,
        threshold: { operator: "=", value: "Canadian", unit: null },
      }),
      [makeFact({ key: "nationality", value: " canadian " })],
      [],
      deadline,
      today,
    );
    expect(result.status).toBe("met");
  });

  it("checks an age limit as of the deadline", () => {
    const result = checkOne(
      makeRequirement({
        id: "age",
        label: "Age limit",
        type: "eligibility",
        fact_key: "date_of_birth",
        document_type: null,
        threshold: { operator: "<=", value: 30, unit: "years" },
      }),
      [makeFact({ key: "date_of_birth", value: "1998-03-15" })],
      [],
      deadline,
      today,
    );
    expect(result.status).toBe("met");
    expect(result.reason).toContain("29");
  });

  it("marks an elapsed deadline expired with days remaining", () => {
    const result = checkOne(
      makeRequirement({
        type: "deadline",
        document_type: null,
        threshold: null,
      }),
      [],
      [],
      "2026-12-12",
      today,
    );
    expect(result.status).toBe("expired");
    expect(result.reason).toContain("1 day");
  });

  it("does not let an optional unmet requirement block readiness", () => {
    const requirement = scoreRequirement({ mandatory: false });
    const results = checkAll([requirement], [], [], deadline, today);
    expect(results[0]?.status).toBe("missing");
    expect(summarize(results, [requirement]).ready).toBe(true);
  });

  it("summarizes counts and mandatory blocking results", () => {
    const requirements = [
      makeRequirement({ id: "one", type: "score", fact_key: "cgpa", document_type: null }),
      makeRequirement({ id: "two", type: "score", fact_key: "ielts_overall", document_type: null }),
      makeRequirement({ id: "three", type: "score", fact_key: "toefl_total", document_type: null, mandatory: false }),
      makeRequirement({ id: "four", type: "score", fact_key: "work_experience_years", document_type: null }),
    ];
    const results = [
      { requirement_id: "one", status: "met", reason: "met", fact_key: "cgpa", mandatory: true },
      { requirement_id: "two", status: "missing", reason: "missing", fact_key: "ielts_overall", mandatory: true },
      { requirement_id: "three", status: "expired", reason: "expired", fact_key: "toefl_total", mandatory: false },
      { requirement_id: "four", status: "unclear", reason: "unclear", fact_key: "work_experience_years", mandatory: true },
    ] as const satisfies readonly import("@/lib/schemas").CheckResult[];
    expect(summarize([...results], requirements)).toEqual({
      total: 4,
      met: 1,
      missing: 1,
      expired: 1,
      unclear: 1,
      mandatory_blocking: 2,
      ready: false,
    });
  });

  it("does not report ready when a mandatory requirement has no result", () => {
    const requirement = scoreRequirement();
    expect(summarize([], [requirement])).toMatchObject({
      total: 1,
      ready: false,
      mandatory_blocking: 1,
    });
  });

  it("preserves the input requirement order", () => {
    const requirements = [
      scoreRequirement({ id: "first" }),
      scoreRequirement({ id: "second" }),
    ];
    expect(checkAll(requirements, [], [], deadline, today).map((r) => r.requirement_id)).toEqual([
      "first",
      "second",
    ]);
  });
});
