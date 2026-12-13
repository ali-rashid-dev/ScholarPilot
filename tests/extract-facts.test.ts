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
  uploadId = "00000000-0000-4000-8000-000000000001",
): ExtractedDocument {
  return {
    upload_id: uploadId,
    filename,
    document_type: "ielts",
    facts,
  };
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

  it("converts numeric model output strings to numbers", () => {
    const result = postProcessExtractedFacts([
      makeDocument("result.pdf", [makeFact({ value: "7.5" })]),
    ]);

    expect(result.facts[0]?.value).toBe(7.5);
  });

  it("keeps conflicting values and adds a conflict warning", () => {
    const result = postProcessExtractedFacts([
      makeDocument(
        "result-one.pdf",
        [makeFact({ value: 7 })],
        "00000000-0000-4000-8000-000000000001",
      ),
      makeDocument("result-two.pdf", [
        makeFact({ value: 8, source_document: "result-two.pdf" }),
      ], "00000000-0000-4000-8000-000000000002"),
    ]);

    expect(result.facts).toHaveLength(2);
    expect(result.warnings).toContain(
      "Conflicting values were found for ielts_overall across documents.",
    );
  });

  it("preserves upload identity when filenames are the same", () => {
    const result = postProcessExtractedFacts([
      makeDocument(
        "result.pdf",
        [makeFact({ value: 7 })],
        "00000000-0000-4000-8000-000000000001",
      ),
      makeDocument(
        "result.pdf",
        [makeFact({ value: 8 })],
        "00000000-0000-4000-8000-000000000002",
      ),
    ]);

    expect(result.facts.map((fact) => fact.upload_id)).toEqual([
      "00000000-0000-4000-8000-000000000001",
      "00000000-0000-4000-8000-000000000002",
    ]);
    expect(result.warnings).toContain(
      "Conflicting values were found for ielts_overall across documents.",
    );
  });
});
