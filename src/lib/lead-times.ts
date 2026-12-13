export const LEAD_TIMES = {
  recommendation_letter: 21,
  ielts: 28,
  ielts_overall: 28,
  toefl: 28,
  toefl_total: 28,
  passport_expiry: 30,
  degree_certificate: 14,
  transcript: 14,
  attestation: 14,
  cv: 3,
  sop: 10,
  essay: 10,
  default_missing_document: 7,
  default_unclear: 1,
} as const satisfies Record<string, number>;

export const BUFFER_DAYS = 3;
export const FINAL_REVIEW_DAYS = 2;

export type LeadTimeKey = keyof typeof LEAD_TIMES;
