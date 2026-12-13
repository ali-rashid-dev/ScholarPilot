import { describe, expect, it } from "vitest";
import {
  CheckResultSchema,
  RequirementSchema,
  StudentFactSchema,
} from "@/lib/schemas";

describe("ScholarPilot schemas", () => {
  it("accepts a valid requirement", () => {
    const requirement = {
      id: "ielts-min-band",
      label: "Minimum IELTS band",
      type: "score",
      mandatory: true,
      fact_key: "ielts_overall",
      document_type: null,
      threshold: { operator: ">=", value: 6.5, unit: "band" },
      source_quote: "Applicants must achieve an IELTS score of at least 6.5.",
    };

    expect(RequirementSchema.safeParse(requirement).success).toBe(true);
  });

  it("rejects a requirement with an empty source quote", () => {
    const requirement = {
      id: "ielts-min-band",
      label: "Minimum IELTS band",
      type: "score",
      mandatory: true,
      fact_key: "ielts_overall",
      document_type: null,
      threshold: null,
      source_quote: "",
    };

    expect(RequirementSchema.safeParse(requirement).success).toBe(false);
  });

  it("rejects a student fact with a malformed expiry date", () => {
    const fact = {
      key: "passport_expiry",
      value: "2030-01-01",
      source_document: "passport.pdf",
      expiry_date: "01-01-2030",
    };

    expect(StudentFactSchema.safeParse(fact).success).toBe(false);
  });

  it("rejects a check result with an unknown status", () => {
    const result = {
      requirement_id: "ielts-min-band",
      status: "passed",
      reason: "The score meets the minimum.",
      fact_key: "ielts_overall",
    };

    expect(CheckResultSchema.safeParse(result).success).toBe(false);
  });
});
