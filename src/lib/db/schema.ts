import {
  boolean,
  date,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uuid,
  varchar,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const requirements = pgTable("requirements", {
  id: text("id").primaryKey(),
  label: text("label").notNull(),
  type: varchar("type", { length: 32 }).notNull(),
  mandatory: boolean("mandatory").notNull().default(true),
  threshold: jsonb("threshold"),
  sourceQuote: text("source_quote").notNull(),
  factKey: text("fact_key"),
  documentType: text("document_type"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const facts = pgTable("facts", {
  id: uuid("id").primaryKey().defaultRandom(),
  uploadId: uuid("upload_id"),
  key: text("key").notNull(),
  value: text("value").notNull(),
  sourceDocument: text("source_document").notNull(),
  evidence: text("evidence").notNull().default(""),
  confidence: varchar("confidence", { length: 8 })
    .$type<"high" | "medium" | "low">()
    .notNull()
    .default("medium"),
  expiryDate: date("expiry_date"),
  issuedDate: date("issued_date"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    uploadId: uuid("upload_id"),
    filename: text("filename").notNull(),
    documentType: text("document_type").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("documents_upload_id_unique").on(table.uploadId)],
);

export const checkResults = pgTable("check_results", {
  requirementId: text("requirement_id").primaryKey(),
  status: varchar("status", { length: 16 })
    .$type<"met" | "missing" | "unclear" | "expired">()
    .notNull(),
  reason: text("reason").notNull(),
  factKey: text("fact_key"),
  mandatory: boolean("mandatory").notNull(),
  manualOverride: boolean("manual_override").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const applicationSettings = pgTable("application_settings", {
  id: text("id").primaryKey().default("default"),
  deadline: date("deadline"),
  programName: text("program_name"),
  planRevision: text("plan_revision").notNull().default("initial"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const tasks = pgTable("tasks", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  dueDate: date("due_date").notNull(),
  dependsOn: text("depends_on").array().notNull().default([]),
  impossible: boolean("impossible").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const plannedTasks = pgTable("planned_tasks", {
  id: text("id").primaryKey(),
  requirementId: text("requirement_id"),
  title: text("title").notNull(),
  startBy: date("start_by").notNull(),
  dueBy: date("due_by").notNull(),
  leadDays: integer("lead_days").notNull(),
  status: varchar("status", { length: 16 })
    .$type<"on_track" | "tight" | "impossible">()
    .notNull(),
  priority: varchar("priority", { length: 16 })
    .$type<"mandatory" | "optional">()
    .notNull(),
  dependsOn: text("depends_on").array().notNull().default([]),
  reason: text("reason").notNull(),
  actionHint: text("action_hint").notNull(),
  completed: boolean("completed").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const drafts = pgTable("drafts", {
  id: uuid("id").primaryKey().defaultRandom(),
  type: varchar("type", { length: 32 }).notNull(),
  content: text("content").notNull(),
  status: varchar("status", { length: 16 }).notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  taskId: text("task_id"),
  requirementId: text("requirement_id"),
  subject: text("subject"),
  body: text("body").notNull().default(""),
  placeholders: text("placeholders").array().notNull().default([]),
  version: integer("version").notNull().default(1),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
});

export const auditLog = pgTable("audit_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  seq: serial("seq").notNull(),
  actor: varchar("actor", { length: 8 }).$type<"agent" | "human">().notNull().default("agent"),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id"),
  summary: text("summary").notNull().default("Legacy event"),
  prevHash: text("prev_hash"),
  hash: text("hash"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>(),
  timestamp: timestamp("timestamp", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("audit_log_seq_unique").on(table.seq)]);

export const auditChainHead = pgTable("audit_chain_head", {
  id: text("id").primaryKey(),
  lastSeq: integer("last_seq").notNull(),
  lastHash: text("last_hash").notNull(),
});
