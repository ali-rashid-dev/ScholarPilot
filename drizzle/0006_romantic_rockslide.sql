CREATE TABLE "audit_chain_head" (
	"id" text PRIMARY KEY NOT NULL,
	"last_seq" integer NOT NULL,
	"last_hash" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "drafts" ALTER COLUMN "type" SET DATA TYPE varchar(32);--> statement-breakpoint
ALTER TABLE "application_settings" ADD COLUMN "program_name" text;--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "seq" serial NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "actor" varchar(8) DEFAULT 'agent' NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "summary" text DEFAULT 'Legacy event' NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "prev_hash" text;--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "hash" text;--> statement-breakpoint
ALTER TABLE "drafts" ADD COLUMN "task_id" text;--> statement-breakpoint
ALTER TABLE "drafts" ADD COLUMN "requirement_id" text;--> statement-breakpoint
ALTER TABLE "drafts" ADD COLUMN "subject" text;--> statement-breakpoint
ALTER TABLE "drafts" ADD COLUMN "body" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "drafts" ADD COLUMN "placeholders" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "drafts" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "drafts" ADD COLUMN "decided_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "audit_log_seq_unique" ON "audit_log" USING btree ("seq");
--> statement-breakpoint
ALTER TABLE "audit_log" RENAME COLUMN "created_at" TO "timestamp";
--> statement-breakpoint
UPDATE "drafts" SET "type" = CASE "type"
	WHEN 'email' THEN 'recommender_email'
	WHEN 'sop' THEN 'sop_outline'
	ELSE "type"
END;
--> statement-breakpoint
UPDATE "drafts" SET "body" = "content", "decided_at" = "reviewed_at";
--> statement-breakpoint
UPDATE "drafts" SET "status" = 'pending' WHERE "status" = 'edited';
--> statement-breakpoint
INSERT INTO "audit_chain_head" ("id", "last_seq", "last_hash")
SELECT 'default', COALESCE(MAX("seq"), 0), 'GENESIS' FROM "audit_log";