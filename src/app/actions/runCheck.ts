"use server";

import type { CheckResult, Requirement, StudentFact } from "@/lib/schemas";

export async function runCheckAction(
  requirements: Requirement[],
  facts: StudentFact[],
): Promise<CheckResult[]> {
  // TODO: Load persisted data and call the deterministic checker.
  void requirements;
  void facts;
  throw new Error("Check action has not been implemented yet.");
}
