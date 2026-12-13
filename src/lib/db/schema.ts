import {
  boolean,
  date,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const requirements = pgTable("requirements", {
  id: text("id").primaryKey(),
  label: text("label").notNull(),
  type: varchar("type", { length: 32 }).notNull(),
  mandatory: boolean("mandatory").notNull().default(true),
  threshold: jsonb("threshold"),
  sourceQuote: text("source_quote").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const facts = pgTable("facts", {
  id: uuid("id").primaryKey().defaultRandom(),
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

export const tasks = pgTable("tasks", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  dueDate: date("due_date").notNull(),
  dependsOn: text("depends_on").array().notNull().default([]),
  impossible: boolean("impossible").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const drafts = pgTable("drafts", {
  id: uuid("id").primaryKey().defaultRandom(),
  type: varchar("type", { length: 16 }).notNull(),
  content: text("content").notNull(),
  status: varchar("status", { length: 16 }).notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
});

export const auditLog = pgTable("audit_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
