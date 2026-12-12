import type { Requirement, Task } from "@/lib/schemas";

export function buildPlan(
  requirements: Requirement[],
  deadline: Date,
): Task[] {
  // TODO: Build a backwards schedule with date-fns and flag impossible tasks.
  void requirements;
  void deadline;
  throw new Error("Planning has not been implemented yet.");
}
