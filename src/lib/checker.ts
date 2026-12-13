import {
  addMonths,
  differenceInCalendarDays,
  differenceInYears,
  format,
  isBefore,
  isValid,
  parseISO,
  startOfDay,
} from "date-fns";
import type { CheckResult, Requirement, StudentFact } from "@/lib/schemas";
import { parseThresholdNumber } from "@/lib/threshold-number";

export interface CheckDocument {
  filename: string;
  document_type: string;
}

export interface CheckSummary {
  total: number;
  met: number;
  missing: number;
  expired: number;
  unclear: number;
  mandatory_blocking: number;
  ready: boolean;
}

function parseDate(value: string | null | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = parseISO(value);
  return isValid(parsed) && format(parsed, "yyyy-MM-dd") === value
    ? parsed
    : null;
}

function makeResult(
  requirement: Requirement,
  status: CheckResult["status"],
  reason: string,
  factKey: string | null = requirement.fact_key,
): CheckResult {
  return {
    requirement_id: requirement.id,
    status,
    reason,
    fact_key: factKey,
    mandatory: requirement.mandatory,
  };
}

function findFact(
  factKey: string | null,
  facts: StudentFact[],
): StudentFact | undefined {
  return factKey
    ? facts.find((fact) => fact.key === factKey)
    : undefined;
}

function normalizedText(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

function compareValue(
  requirement: Requirement,
  actual: number,
  expected: number,
): CheckResult["status"] {
  if (requirement.threshold?.operator === ">=") {
    return actual >= expected ? "met" : "missing";
  }
  if (requirement.threshold?.operator === "<=") {
    return actual <= expected ? "met" : "missing";
  }
  if (requirement.threshold?.operator === "=") {
    return actual === expected ? "met" : "missing";
  }
  return "unclear";
}

function checkDocument(
  requirement: Requirement,
  facts: StudentFact[],
  documents: CheckDocument[],
): CheckResult {
  if (!requirement.document_type?.trim()) {
    return makeResult(
      requirement,
      "unclear",
      "Confirm which uploaded document type satisfies this requirement.",
    );
  }

  const documentType = normalizedText(requirement.document_type);
  const matchingDocuments = documents.filter(
    (document) => normalizedText(document.document_type) === documentType,
  );
  const recommendationCountRequirement =
    documentType === "recommendation_letter" && requirement.threshold;

  if (recommendationCountRequirement) {
    const threshold = requirement.threshold;
    const requiredCount = threshold
      ? parseThresholdNumber(threshold.value)
      : null;
    if (
      requiredCount === null ||
      !Number.isInteger(requiredCount) ||
      !threshold ||
      ![">=", "<=", "="].includes(threshold.operator)
    ) {
      return makeResult(
        requirement,
        "unclear",
        "Confirm the required number of recommendation letters.",
      );
    }

    const countFact = findFact("recommendation_letters_count", facts);
    if (countFact?.confidence === "low") {
      return makeResult(
        requirement,
        "unclear",
        "Confirm the low-confidence recommendation letter count.",
        countFact.key,
      );
    }
    const actualCount = countFact
      ? parseThresholdNumber(countFact.value)
      : matchingDocuments.length;
    if (actualCount === null || !Number.isInteger(actualCount)) {
      return makeResult(
        requirement,
        "unclear",
        "Confirm the number of recommendation letters available.",
        countFact?.key ?? requirement.fact_key,
      );
    }
    const status = compareValue(
      requirement,
      actualCount,
      requiredCount,
    );
    const reason =
      status === "met"
        ? `${actualCount} recommendation letter${actualCount === 1 ? "" : "s"} meet the required count of ${requiredCount}.`
        : `${actualCount} recommendation letter${actualCount === 1 ? "" : "s"} do not meet the required count of ${requiredCount}.`;
    return makeResult(
      requirement,
      status,
      reason,
      countFact?.key ?? requirement.fact_key,
    );
  }

  return matchingDocuments.length > 0
    ? makeResult(
        requirement,
        "met",
        `${matchingDocuments.length} ${requirement.document_type} document${matchingDocuments.length === 1 ? "" : "s"} uploaded.`,
      )
    : makeResult(
        requirement,
        "missing",
        `No ${requirement.document_type} document has been uploaded.`,
      );
}

function checkWithinMonths(
  requirement: Requirement,
  facts: StudentFact[],
  documents: CheckDocument[],
  deadline: string,
): CheckResult {
  if (
    requirement.type === "document" &&
    (!requirement.document_type?.trim() ||
      !documents.some(
        (document) =>
          normalizedText(document.document_type) ===
          normalizedText(requirement.document_type ?? ""),
      ))
  ) {
    return requirement.document_type?.trim()
      ? makeResult(
          requirement,
          "missing",
          `No ${requirement.document_type} document has been uploaded.`,
        )
      : makeResult(
          requirement,
          "unclear",
          "Confirm which uploaded document type satisfies this requirement.",
        );
  }

  const fact = findFact(requirement.fact_key, facts);
  if (!requirement.fact_key) {
    return makeResult(
      requirement,
      "unclear",
      "Confirm which fact contains the expiry date to check.",
    );
  }
  if (!fact) {
    return makeResult(
      requirement,
      "missing",
      `No confirmed ${requirement.fact_key} fact was found.`,
    );
  }
  if (fact.confidence === "low") {
    return makeResult(
      requirement,
      "unclear",
      `Confirm the low-confidence ${fact.key} value before checking its validity.`,
      fact.key,
    );
  }

  const expires = parseDate(fact.expiry_date);
  const deadlineDate = parseDate(deadline);
  const months = requirement.threshold
    ? parseThresholdNumber(requirement.threshold.value)
    : null;
  if (!expires) {
    return makeResult(
      requirement,
      "unclear",
      `Confirm the expiry date for ${fact.key}.`,
      fact.key,
    );
  }
  if (!deadlineDate || months === null || !Number.isInteger(months) || months < 0) {
    return makeResult(
      requirement,
      "unclear",
      "Confirm the application deadline and required validity period.",
      fact.key,
    );
  }

  const requiredUntil = addMonths(deadlineDate, months);
  const status = isBefore(startOfDay(expires), startOfDay(requiredUntil))
    ? "expired"
    : "met";
  const expirySubject =
    fact.key === "passport_expiry"
      ? "Passport"
      : fact.key === "ielts_overall"
        ? "IELTS result"
        : fact.key === "toefl_total"
          ? "TOEFL result"
          : fact.key;
  const reason =
    status === "expired"
      ? `${expirySubject} expires ${fact.expiry_date}, needs to be valid until ${format(requiredUntil, "yyyy-MM-dd")}.`
      : `${expirySubject} expires ${fact.expiry_date} and is valid through ${format(requiredUntil, "yyyy-MM-dd")}.`;
  return makeResult(requirement, status, reason, fact.key);
}

function checkScore(
  requirement: Requirement,
  facts: StudentFact[],
  deadline: string,
): CheckResult {
  if (!requirement.fact_key) {
    return makeResult(
      requirement,
      "unclear",
      "Confirm which student fact contains the score to check.",
      null,
    );
  }

  const fact = findFact(requirement.fact_key, facts);
  if (!fact) {
    return makeResult(
      requirement,
      "missing",
      `No confirmed ${requirement.fact_key} fact was found.`,
    );
  }
  if (fact.confidence === "low") {
    return makeResult(
      requirement,
      "unclear",
      `Confirm the low-confidence ${fact.key} value before checking it.`,
      fact.key,
    );
  }

  if (fact.key === "cgpa" && requirement.threshold?.unit) {
    const scaleFact = findFact("cgpa_scale", facts);
    const requirementScale = requirement.threshold.unit.match(/\d+(?:[.,]\d+)?/)?.[0];
    const factScale = scaleFact
      ? String(scaleFact.value).match(/\d+(?:[.,]\d+)?/)?.[0]
      : null;
    if (
      requirementScale &&
      factScale &&
      parseThresholdNumber(requirementScale) !== parseThresholdNumber(factScale)
    ) {
      return makeResult(
        requirement,
        "unclear",
        `The CGPA scale ${factScale} differs from the required scale ${requirementScale}; confirm comparability.`,
        fact.key,
      );
    }
  }

  const expires = parseDate(fact.expiry_date);
  const deadlineDate = parseDate(deadline);
  if (fact.expiry_date && !expires) {
    return makeResult(
      requirement,
      "unclear",
      `Confirm the expiry date for ${fact.key}.`,
      fact.key,
    );
  }
  if (fact.expiry_date && !deadlineDate) {
    return makeResult(
      requirement,
      "unclear",
      "Confirm the application deadline before checking score validity.",
      fact.key,
    );
  }
  if (expires && deadlineDate && isBefore(startOfDay(expires), startOfDay(deadlineDate))) {
    return makeResult(
      requirement,
      "expired",
      `${fact.key} expires ${fact.expiry_date}, before the application deadline ${deadline}.`,
      fact.key,
    );
  }

  const actual = parseThresholdNumber(fact.value);
  const expected = requirement.threshold
    ? parseThresholdNumber(requirement.threshold.value)
    : null;
  if (actual === null || expected === null || !requirement.threshold) {
    return makeResult(
      requirement,
      "unclear",
      "Confirm the score and numeric requirement threshold.",
      fact.key,
    );
  }

  const status = compareValue(requirement, actual, expected);
  const displayName = requirement.label;
  let reason: string;
  if (status === "met") {
    reason = `${displayName} ${actual} meets the required ${requirement.threshold.operator} ${expected}.`;
  } else if (requirement.threshold.operator === ">=") {
    reason = `${displayName} ${actual} is below the required ${expected}.`;
  } else if (requirement.threshold.operator === "<=") {
    reason = `${displayName} ${actual} is above the required ${expected}.`;
  } else {
    reason = `${displayName} ${actual} does not equal the required ${expected}.`;
  }
  return makeResult(requirement, status, reason, fact.key);
}

function checkEligibility(
  requirement: Requirement,
  facts: StudentFact[],
  deadline: string,
): CheckResult {
  if (!requirement.fact_key) {
    return makeResult(
      requirement,
      "unclear",
      "Confirm which student fact is relevant to this eligibility requirement.",
      null,
    );
  }
  const fact = findFact(requirement.fact_key, facts);
  if (!fact) {
    return makeResult(
      requirement,
      "missing",
      `No confirmed ${requirement.fact_key} fact was found.`,
    );
  }
  if (fact.confidence === "low") {
    return makeResult(
      requirement,
      "unclear",
      `Confirm the low-confidence ${fact.key} value before checking eligibility.`,
      fact.key,
    );
  }
  const expected = requirement.threshold?.value;

  if (fact.key === "nationality" || fact.key === "degree_status") {
    if (typeof expected !== "string" || !expected.trim()) {
      return makeResult(
        requirement,
        "unclear",
        `Confirm the required ${fact.key === "nationality" ? "nationality" : "degree status"}.`,
        fact.key,
      );
    }
    const matches =
      normalizedText(String(fact.value)) === normalizedText(expected);
    return makeResult(
      requirement,
      matches ? "met" : "missing",
      matches
        ? `${fact.key === "nationality" ? "Nationality" : "Degree status"} ${fact.value} matches the requirement.`
        : `${fact.key === "nationality" ? "Nationality" : "Degree status"} ${fact.value} does not match the required ${expected}.`,
      fact.key,
    );
  }

  if (fact.key === "date_of_birth") {
    const birthDate = parseDate(String(fact.value));
    const deadlineDate = parseDate(deadline);
    const ageLimit = requirement.threshold
      ? parseThresholdNumber(requirement.threshold.value)
      : null;
    if (
      !birthDate ||
      !deadlineDate ||
      ageLimit === null ||
      requirement.threshold?.operator !== "<=" ||
      isBefore(deadlineDate, birthDate)
    ) {
      return makeResult(
        requirement,
        "unclear",
        "Confirm the date of birth, application deadline, and age limit.",
        fact.key,
      );
    }
    const age = differenceInYears(deadlineDate, birthDate);
    return makeResult(
      requirement,
      age <= ageLimit ? "met" : "missing",
      age <= ageLimit
        ? `Age ${age} at the application deadline is within the limit of ${ageLimit}.`
        : `Age ${age} at the application deadline exceeds the limit of ${ageLimit}.`,
      fact.key,
    );
  }

  return makeResult(
    requirement,
    "unclear",
    `Confirm how ${fact.key} determines eligibility.`,
    fact.key,
  );
}

export function checkOne(
  requirement: Requirement,
  facts: StudentFact[],
  documents: CheckDocument[],
  deadline: string,
  today: string,
): CheckResult {
  if (requirement.type === "deadline") {
    const deadlineDate = parseDate(deadline);
    const todayDate = parseDate(today);
    if (!deadlineDate || !todayDate) {
      return makeResult(
        requirement,
        "unclear",
        "Confirm the application deadline and today's date.",
      );
    }
    const daysRemaining = differenceInCalendarDays(deadlineDate, todayDate);
    return makeResult(
      requirement,
      daysRemaining >= 0 ? "met" : "expired",
      daysRemaining >= 0
        ? `The application deadline is in ${daysRemaining} day${daysRemaining === 1 ? "" : "s"}.`
        : `The application deadline passed ${Math.abs(daysRemaining)} day${Math.abs(daysRemaining) === 1 ? "" : "s"} ago.`,
    );
  }

  if (requirement.threshold?.operator === "within_months") {
    return checkWithinMonths(requirement, facts, documents, deadline);
  }
  if (requirement.type === "document") {
    return checkDocument(requirement, facts, documents);
  }
  if (requirement.type === "score") {
    return checkScore(requirement, facts, deadline);
  }
  return checkEligibility(requirement, facts, deadline);
}

export function checkAll(
  requirements: Requirement[],
  facts: StudentFact[],
  documents: CheckDocument[],
  deadline: string,
  today: string,
): CheckResult[] {
  return requirements.map((requirement) =>
    checkOne(requirement, facts, documents, deadline, today),
  );
}

export function summarize(
  results: CheckResult[],
  requirements: Requirement[],
): CheckSummary {
  const mandatoryRequirements = requirements.filter(
    (requirement) => requirement.mandatory,
  );
  const met = results.filter((result) => result.status === "met").length;
  const mandatoryBlocking = mandatoryRequirements.filter(
    (requirement) =>
      !results.some(
        (result) =>
          result.requirement_id === requirement.id && result.status === "met",
      ),
  ).length;
  return {
    total: requirements.length,
    met,
    missing: results.filter((result) => result.status === "missing").length,
    expired: results.filter((result) => result.status === "expired").length,
    unclear: results.filter((result) => result.status === "unclear").length,
    mandatory_blocking: mandatoryBlocking,
    ready: mandatoryBlocking === 0,
  };
}
