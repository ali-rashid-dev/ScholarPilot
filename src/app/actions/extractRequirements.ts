"use server";

import type { RequirementsExtraction } from "@/lib/schemas";

export async function extractRequirementsAction(
  documentText: string,
): Promise<RequirementsExtraction> {
  // TODO: Call the requirement extraction module and persist its result.
  void documentText;
  throw new Error("Requirement extraction action has not been implemented yet.");
}
