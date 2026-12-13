CREATE TABLE "application_settings" (
	"id" text PRIMARY KEY DEFAULT 'default' NOT NULL,
	"deadline" date,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "check_results" (
	"requirement_id" text PRIMARY KEY NOT NULL,
	"status" varchar(16) NOT NULL,
	"reason" text NOT NULL,
	"fact_key" text,
	"mandatory" boolean NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"filename" text NOT NULL,
	"document_type" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "requirements" ADD COLUMN "fact_key" text;--> statement-breakpoint
ALTER TABLE "requirements" ADD COLUMN "document_type" text;--> statement-breakpoint
CREATE UNIQUE INDEX "documents_filename_unique" ON "documents" USING btree ("filename");