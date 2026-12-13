import { z } from "zod";

export const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const isoDateStringSchema = z.string().regex(ISO_DATE_REGEX);
export const ALLOWED_FACT_KEYS = [
  "cgpa",
  "cgpa_scale",
  "degree_name",
  "degree_status",
  "institution",
  "graduation_date",
  "ielts_overall",
  "ielts_test_date",
  "toefl_total",
  "toefl_test_date",
  "passport_expiry",
  "nationality",
  "full_name",
  "date_of_birth",
  "work_experience_years",
  "publications_count",
  "recommendation_letters_count",
] as const;
export const DOCUMENT_TYPES = [
  "transcript",
  "cv",
  "ielts",
  "toefl",
  "passport",
  "degree_certificate",
  "recommendation_letter",
  "attestation",
  "sop",
  "essay",
  "other",
] as const;
const isoDateSchema = isoDateStringSchema;
const deadlineSchema = z
  .string()
  .regex(/^(?:\d{4}-\d{2}-\d{2})?$/);

export const RequirementSchema = z.object({
  id: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .describe("Kebab-case identifier for the requirement, such as ielts-min-band."),
  label: z.string().describe("Short, human-readable requirement label."),
  type: z
    .enum(["document", "score", "deadline", "eligibility"])
    .describe("Category of requirement."),
  mandatory: z.boolean().describe("Whether the student must satisfy this requirement."),
  fact_key: z
    .string()
    .nullable()
    .describe("Normalized student fact key used to check this requirement, or null."),
  document_type: z
    .enum(DOCUMENT_TYPES)
    .nullable()
    .describe(
      `Document type required for an uploaded-document requirement (${DOCUMENT_TYPES.join(", ")}), or null.`,
    ),
  threshold: z
    .object({
      operator: z
        .enum([">=", "<=", "=", "within_months"])
        .describe("Comparison or time-window operator for the threshold."),
      value: z
        .union([z.number(), z.string()])
        .describe("Numeric or textual threshold value."),
      unit: z
        .string()
        .nullable()
        .describe("Unit for the threshold value, or null when no unit applies."),
    })
    .nullable()
    .describe("Requirement threshold, or null when no threshold applies."),
  source_quote: z
    .string()
    .min(1)
    .describe("Non-empty exact text copied from the program page."),
});

export const StudentFactSchema = z.object({
  key: z.string().describe("Normalized fact key, such as cgpa or passport_expiry."),
  value: z
    .union([z.string(), z.number()])
    .describe("Student fact value as text or a number."),
  source_document: z
    .string()
    .describe("Filename or document identifier where this fact was found."),
  expiry_date: isoDateSchema
    .nullable()
    .describe("Expiry date in YYYY-MM-DD format, or null if not applicable."),
  issued_date: isoDateSchema
    .nullable()
    .optional()
    .describe("Issue date in YYYY-MM-DD format when known."),
  confidence: z
    .enum(["high", "medium", "low"])
    .optional()
    .describe("Human-reviewed fact confidence level when available."),
});

export const RequirementsExtractionSchema = z.object({
  program_name: z.string().describe("Name of the academic program."),
  deadline: deadlineSchema.describe(
    "Application deadline in YYYY-MM-DD format, or an empty string if no clear deadline is stated.",
  ),
  requirements: z
    .array(RequirementSchema)
    .describe("Requirements extracted from the program information."),
});

export const CheckResultSchema = z.object({
  requirement_id: z
    .string()
    .describe("Identifier of the requirement being checked."),
  status: z
    .enum(["met", "missing", "unclear", "expired"])
    .describe("Outcome of checking the requirement against student facts."),
  reason: z.string().describe("Explanation of the check outcome."),
  fact_key: z
    .string()
    .nullable()
    .describe("Key of the student fact used for the check, or null if none."),
  mandatory: z
    .boolean()
    .describe("Whether the checked requirement is mandatory."),
});

export const TaskSchema = z.object({
  id: z.string().min(1).describe("Stable identifier for the planned task."),
  requirement_id: z
    .string()
    .nullable()
    .describe("Related requirement identifier, or null for a plan-level task."),
  title: z.string().min(1).describe("Short title of the planned task."),
  start_by: isoDateSchema.describe("Latest date to begin the task in YYYY-MM-DD format."),
  due_by: isoDateSchema.describe("Date the task should be complete in YYYY-MM-DD format."),
  lead_days: z
    .number()
    .int()
    .min(0)
    .max(3650)
    .describe("Estimated task lead time in days; editable by the applicant."),
  status: z
    .enum(["on_track", "tight", "impossible"])
    .describe("Schedule status based on the time available before start_by."),
  priority: z
    .enum(["mandatory", "optional"])
    .describe("Whether the task is mandatory or optional."),
  depends_on: z
    .array(z.string())
    .describe("Identifiers of prerequisite tasks that must be completed first."),
  reason: z.string().describe("Plain-English explanation of the schedule estimate."),
  action_hint: z.string().describe("Generic next action for the applicant."),
});

export const PlanSchema = z.object({
  deadline: isoDateSchema.describe("Application deadline in YYYY-MM-DD format."),
  today: isoDateSchema.describe("Reference date used to calculate the plan."),
  tasks: z.array(TaskSchema).describe("Tasks ordered for the application plan."),
});

export const taskSchema = TaskSchema;

export const DraftSchema = z.object({
  id: z.string().uuid().describe("Unique identifier for the draft."),
  type: z
    .enum(["recommender_email", "document_request", "sop_outline"])
    .describe("Kind of human-reviewed draft."),
  task_id: z.string().nullable().describe("Related plan task ID, or null."),
  requirement_id: z
    .string()
    .nullable()
    .describe("Related program requirement ID, or null."),
  subject: z.string().nullable().describe("Draft subject, or null for outlines."),
  body: z.string().describe("Draft content for the human to review."),
  placeholders: z
    .array(z.string())
    .describe("Bracketed values the human must fill in."),
  status: z
    .enum(["pending", "approved", "rejected"])
    .describe("Human approval state."),
  version: z.number().int().positive().describe("Draft revision number."),
  created_at: z
    .string()
    .datetime()
    .describe("Draft creation time in ISO format."),
  decided_at: z
    .string()
    .datetime()
    .nullable()
    .describe("Time of the latest approval or rejection, or null."),
});
export const draftSchema = DraftSchema;

export const requirementTypeSchema = RequirementSchema.shape.type;
export const requirementSchema = RequirementSchema;
export const studentFactSchema = StudentFactSchema;
export const checkResultSchema = CheckResultSchema;
export const requirementsExtractionSchema = RequirementsExtractionSchema;

export type Requirement = z.infer<typeof RequirementSchema>;
export type StudentFact = z.infer<typeof StudentFactSchema>;
export type RequirementsExtraction = z.infer<
  typeof RequirementsExtractionSchema
>;
export type VerifiedRequirement = Requirement & { verified: boolean };
export type VerifiedRequirementsExtraction = Omit<
  RequirementsExtraction,
  "requirements"
> & {
  requirements: VerifiedRequirement[];
  warnings: string[];
};
export type CheckResult = z.infer<typeof CheckResultSchema>;
export type Task = z.infer<typeof TaskSchema>;
export type Plan = z.infer<typeof PlanSchema>;
export type Draft = z.infer<typeof DraftSchema>;
