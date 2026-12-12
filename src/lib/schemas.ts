import { z } from "zod";

export const requirementTypeSchema = z.enum([
  "document",
  "score",
  "deadline",
  "eligibility",
]);

export const requirementSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  type: requirementTypeSchema,
  mandatory: z.boolean(),
  threshold: z.union([z.string(), z.number()]).optional(),
  source_quote: z.string().min(1),
});

export const studentFactSchema = z.object({
  key: z.string().min(1),
  value: z.string(),
  source_document: z.string().min(1),
  expiry_date: z.string().date().nullable().optional(),
  issued_date: z.string().date().nullable().optional(),
});

export const checkResultSchema = z.object({
  requirement_id: z.string().min(1),
  status: z.enum(["met", "missing", "unclear", "expired"]),
  reason: z.string().min(1),
});

export const taskSchema = z.object({
  title: z.string().min(1),
  due_date: z.string().date(),
  depends_on: z.array(z.string()),
  impossible: z.boolean(),
});

export const draftSchema = z.object({
  id: z.string().min(1),
  type: z.enum(["email", "sop"]),
  content: z.string().min(1),
  status: z.enum(["pending", "approved", "edited", "rejected"]),
  created_at: z.string().datetime(),
});

export const requirementsExtractionSchema = z.object({
  requirements: z.array(requirementSchema),
  deadline: z.string().date().nullable(),
});

export type Requirement = z.infer<typeof requirementSchema>;
export type StudentFact = z.infer<typeof studentFactSchema>;
export type CheckResult = z.infer<typeof checkResultSchema>;
export type Task = z.infer<typeof taskSchema>;
export type Draft = z.infer<typeof draftSchema>;
export type RequirementsExtraction = z.infer<
  typeof requirementsExtractionSchema
>;
