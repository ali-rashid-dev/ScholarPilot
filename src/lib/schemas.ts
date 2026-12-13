import { z } from "zod";

export const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const isoDateStringSchema = z.string().regex(ISO_DATE_REGEX);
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
});

export const taskSchema = z.object({
  title: z.string().min(1).describe("Short title of the planned task."),
  due_date: z.string().date().describe("Task due date in YYYY-MM-DD format."),
  depends_on: z.array(z.string()).describe("Identifiers of prerequisite tasks."),
  impossible: z.boolean().describe("Whether the task cannot be completed by its due date."),
});

export const draftSchema = z.object({
  id: z.string().min(1).describe("Unique identifier for the draft."),
  type: z.enum(["email", "sop"]).describe("Kind of draft."),
  content: z.string().min(1).describe("Draft text."),
  status: z
    .enum(["pending", "approved", "edited", "rejected"])
    .describe("Review status of the draft."),
  created_at: z.string().datetime().describe("Draft creation timestamp in ISO format."),
});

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
export type Task = z.infer<typeof taskSchema>;
export type Draft = z.infer<typeof draftSchema>;
