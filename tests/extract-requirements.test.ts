import { describe, expect, it } from "vitest";
import {
  verifyRequirementQuotes,
} from "@/lib/ai/extract-requirements";
import type { RequirementsExtraction } from "@/lib/schemas";

function verifyQuote(sourceQuote: string, sourceText: string) {
  const extraction: RequirementsExtraction = {
    program_name: "Future Scholars",
    deadline: "2027-03-24",
    requirements: [
      {
        id: "personal-statement",
        label: "Personal statement",
        type: "document",
        mandatory: true,
        fact_key: null,
        document_type: "personal_statement",
        threshold: null,
        source_quote: sourceQuote,
      },
    ],
  };

  return verifyRequirementQuotes(extraction, sourceText).requirements[0]
    .verified;
}

describe("requirement quote verification", () => {
  it("verifies an exact quote", () => {
    expect(
      verifyQuote(
        "Applicants must submit a personal statement.",
        "Applicants must submit a personal statement.",
      ),
    ).toBe(true);
  });

  it("ignores extra whitespace", () => {
    expect(
      verifyQuote(
        "Applicants must submit a personal statement.",
        "Applicants   must\nsubmit a personal statement.",
      ),
    ).toBe(true);
  });

  it("normalizes curly quotation marks", () => {
    expect(
      verifyQuote(
        'Submit a "personal statement" with your application.',
        "Submit a “personal statement” with your application.",
      ),
    ).toBe(true);
  });

  it("rejects a quote with a changed word", () => {
    expect(
      verifyQuote(
        "Applicants must upload a personal statement.",
        "Applicants must submit a personal statement.",
      ),
    ).toBe(false);
  });

  it("does not match a quote inside a larger word", () => {
    expect(verifyQuote("ship", "Scholarships are available.")).toBe(false);
  });
});
