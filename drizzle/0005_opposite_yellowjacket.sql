DROP INDEX "documents_filename_unique";--> statement-breakpoint
ALTER TABLE "application_settings" ADD COLUMN "plan_revision" text DEFAULT 'initial' NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "upload_id" uuid;--> statement-breakpoint
ALTER TABLE "facts" ADD COLUMN "upload_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "documents_upload_id_unique" ON "documents" USING btree ("upload_id");