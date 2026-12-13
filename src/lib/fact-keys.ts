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

export const DATE_FACT_KEYS = [
  "graduation_date",
  "ielts_test_date",
  "toefl_test_date",
  "passport_expiry",
  "date_of_birth",
] as const;

export type FactKey = (typeof ALLOWED_FACT_KEYS)[number];
