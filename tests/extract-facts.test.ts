import { describe, expect, it } from "vitest";
import {
  postProcessExtractedFacts,
  type ExtractedDocument,
  type ExtractedFact,
} from "@/lib/ai/extract-facts";

function makeFact(
  overrides: Partial<ExtractedFact> = {},
): ExtractedFact {
  return {
    key: "ielts_overall",
    value: 7,
    source_document: "result.pdf",
    expiry_date: null,
    issued_date: null,
    evidence: "Overall Band Score 7.0",
    confidence: "high",
    ...overrides,
  };
}

function makeDocument(
  filename: string,
  facts: ExtractedFact[],
): ExtractedDocument {
  return { filename, document_type: "ielts", facts };
}

describe("document fact post-processing", () => {
  it("drops facts with unknown keys", () => {
    const result = postProcessExtractedFacts([
      makeDocument(
        "result.pdf",
        [makeFact({ key: "passport_number" })],
      ),
    ]);

    expect(result.facts).toEqual([]);
  });

  it("omits sensitive identifying text", () => {
    const result = postProcessExtractedFacts([
      makeDocument("passport.pdf", [
        makeFact({
          key: "full_name",
          value: "123 Main Street",
          evidence: "Name: 123 Main Street",
        }),
      ]),
    ]);

    expect(result.facts).toEqual([]);
    expect(result.warnings).toContain(
      "Potentially sensitive identifying text was omitted from passport.pdf (full_name).",
    );
  });

  it("drops invalid dates and adds a warning", () => {
    const result = postProcessExtractedFacts([
      makeDocument(
        "transcript.pdf",
        [
          makeFact({
            key: "graduation_date",
            value: "2024/02/31",
          }),
        ],
      ),
    ]);

    expect(result.facts).toEqual([]);
    expect(result.warnings).toContain(
      "Invalid date value dropped from transcript.pdf (graduation_date).",
    );
  });

  it("lowers confidence and warns about an invalid IELTS score", () => {
    const result = postProcessExtractedFacts([
      makeDocument("result.pdf", [makeFact({ value: 9.5 })]),
    ]);

    expect(result.facts[0]?.confidence).toBe("low");
    expect(result.warnings).toContain(
      "IELTS overall score is outside the expected 0-9 range or not in 0.5 steps. Review result.pdf (ielts_overall).",
    );
  });

  it("keeps conflicting values and adds a conflict warning", () => {
    const result = postProcessExtractedFacts([
      makeDocument("result-one.pdf", [makeFact({ value: 7 })]),
      makeDocument("result-two.pdf", [
        makeFact({ value: 8, source_document: "result-two.pdf" }),
      ]),
    ]);

    expect(result.facts).toHaveLength(2);
    expect(result.warnings).toContain(
      "Conflicting values were found for ielts_overall across documents.",
    );
  });
});
