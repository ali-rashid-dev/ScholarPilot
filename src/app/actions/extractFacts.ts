"use server";

import type { StudentFact } from "@/lib/schemas";

export async function extractFactsAction(
  file: File,
): Promise<StudentFact[]> {
  // TODO: Read the uploaded document, extract facts, and persist them.
  void file;
  throw new Error("Fact extraction action has not been implemented yet.");
}
