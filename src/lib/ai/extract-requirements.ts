import type { RequirementsExtraction } from "@/lib/schemas";

export async function extractRequirements(
  documentText: string,
): Promise<RequirementsExtraction> {
  // TODO: Use generateObject with Gemini to extract requirements and quoted evidence.
  void documentText;
  throw new Error("Requirement extraction has not been implemented yet.");
}
