export { ALLOWED_FACT_KEYS } from "@/lib/schemas";
import { ALLOWED_FACT_KEYS } from "@/lib/schemas";

export const DATE_FACT_KEYS = [
  "graduation_date",
  "ielts_test_date",
  "toefl_test_date",
  "passport_expiry",
  "date_of_birth",
] as const;

export type FactKey = (typeof ALLOWED_FACT_KEYS)[number];
