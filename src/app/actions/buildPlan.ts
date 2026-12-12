"use server";

import type { Requirement, Task } from "@/lib/schemas";

export async function buildPlanAction(
  requirements: Requirement[],
  deadline: string,
): Promise<Task[]> {
  // TODO: Validate inputs, build a backwards plan, and persist its tasks.
  void requirements;
  void deadline;
  throw new Error("Plan action has not been implemented yet.");
}
