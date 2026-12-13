import {
  addMonths,
  addYears,
  isAfter,
  isBefore,
  isValid,
  parseISO,
  startOfDay,
} from "date-fns";
import type { CheckResult, Requirement, StudentFact } from "@/lib/schemas";
import { parseThresholdNumber } from "@/lib/threshold-number";

interface CheckOptions {
  asOf?: Date;
  deadline?: Date | string | null;
}

function normalize(value: string): string {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function parseDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const parsed = value instanceof Date ? value : parseISO(value);
  return isValid(parsed) ? parsed : null;
}

function findFact(
  requirement: Requirement,
  facts: StudentFact[],
): StudentFact | undefined {
  const targets = [requirement.id, requirement.label].map(normalize);
  return facts.find((fact) => {
    const key = normalize(fact.key);
    return targets.some(
      (target) =>
        key === target ||
        key.startsWith(`${target} `) ||
        target.startsWith(`${key} `),
    );
  });
}

function result(
  requirement: Requirement,
  status: CheckResult["status"],
  reason: string,
  factKey: string | null = null,
): CheckResult {
  return { requirement_id: requirement.id, status, reason, fact_key: factKey };
}

export function checkRequirement(
  requirement: Requirement,
  facts: StudentFact[],
  options: CheckOptions = {},
): CheckResult {
  const asOf = options.asOf ?? new Date();

  if (requirement.type === "deadline") {
    const thresholdValue = requirement.threshold?.value;
    const deadline =
      parseDate(options.deadline) ??
      parseDate(typeof thresholdValue === "string" ? thresholdValue : null);
    if (!deadline) {
      return result(requirement, "unclear", "The deadline date is not available.");
    }
    return isBefore(startOfDay(deadline), startOfDay(asOf))
      ? result(requirement, "expired", "The application deadline has passed.")
      : result(requirement, "met", "The application deadline is still upcoming.");
  }

  const fact = findFact(requirement, facts);
  if (!fact) {
    return result(
      requirement,
      requirement.mandatory ? "missing" : "unclear",
      requirement.mandatory
        ? `No document or fact was found for ${requirement.label}.`
        : `There is not enough information to verify ${requirement.label}.`,
    );
  }

  const factKey = fact.key;
  const expiryDate = parseDate(fact.expiry_date);
  const deadline = parseDate(options.deadline);
  if (expiryDate) {
    const requiredValidityDate =
      normalize(requirement.label).includes("passport") && deadline
        ? addMonths(deadline, 6)
        : asOf;
    if (expiryDate < requiredValidityDate) {
      return result(
        requirement,
        "expired",
        normalize(requirement.label).includes("passport") && deadline
          ? "The passport expires before six months beyond the application deadline."
          : `${fact.key} expired on ${fact.expiry_date}.`,
        factKey,
      );
    }
  }

  if (normalize(requirement.label).includes("ielts") && fact.issued_date) {
    const issuedDate = parseDate(fact.issued_date);
    if (!issuedDate) {
      return result(requirement, "unclear", "The IELTS test date is invalid.", factKey);
    }
    if (
      isAfter(
        startOfDay(asOf),
        addYears(startOfDay(issuedDate), 2),
      )
    ) {
      return result(
        requirement,
        "expired",
        `The IELTS result is more than two years old (taken ${fact.issued_date}).`,
        factKey,
      );
    }
  }

  if (requirement.type === "score") {
    const score = Number.parseFloat(String(fact.value));
    const threshold = requirement.threshold;
    const thresholdValue = threshold
      ? parseThresholdNumber(threshold.value)
      : null;
    if (
      !threshold ||
      !Number.isFinite(score) ||
      thresholdValue === null ||
      threshold.operator === "within_months"
    ) {
      return result(
        requirement,
        "unclear",
        "The score or required threshold is not numeric.",
        factKey,
      );
    }
    const meetsThreshold =
      threshold.operator === ">="
        ? score >= thresholdValue
        : threshold.operator === "<="
          ? score <= thresholdValue
          : score === thresholdValue;
    return meetsThreshold
      ? result(
          requirement,
          "met",
          `${score} meets the requirement threshold of ${thresholdValue}.`,
          factKey,
        )
      : result(
          requirement,
          "missing",
          `${score} does not meet the requirement threshold of ${thresholdValue}.`,
          factKey,
        );
  }

  if (!String(fact.value).trim()) {
    return result(
      requirement,
      "unclear",
      `The ${fact.key} document has no readable value.`,
      factKey,
    );
  }

  return result(
    requirement,
    "met",
    `${requirement.label} was verified from ${fact.source_document}.`,
    factKey,
  );
}

export function runChecks(
  requirements: Requirement[],
  facts: StudentFact[],
  options: CheckOptions = {},
): CheckResult[] {
  return requirements.map((requirement) =>
    checkRequirement(requirement, facts, options),
  );
}
