import type { StudentFact } from "@/lib/schemas";

export async function extractFacts(
  file: Uint8Array,
  mimeType: string,
  fileName: string,
): Promise<StudentFact[]> {
  // TODO: Send the document as Gemini file input and extract sourced facts.
  void file;
  void mimeType;
  void fileName;
  throw new Error("Fact extraction has not been implemented yet.");
}
