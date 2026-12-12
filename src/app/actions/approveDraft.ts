"use server";

export type DraftReview = "approve" | "edit" | "reject";

export async function approveDraftAction(
  draftId: string,
  decision: DraftReview,
  editedContent?: string,
): Promise<void> {
  // TODO: Persist the human decision and add an audit-log entry; never submit.
  void draftId;
  void decision;
  void editedContent;
  throw new Error("Draft review action has not been implemented yet.");
}
