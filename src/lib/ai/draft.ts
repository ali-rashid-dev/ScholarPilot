export type DraftType = "email" | "sop";

export interface DraftInput {
  type: DraftType;
  prompt: string;
  studentFacts: string;
  scholarshipName: string;
}

export interface DraftOutput {
  type: DraftType;
  content: string;
}

export async function createDraft(input: DraftInput): Promise<DraftOutput> {
  // TODO: Use generateObject with Gemini to create a human-reviewable draft.
  void input;
  throw new Error("Draft generation has not been implemented yet.");
}
