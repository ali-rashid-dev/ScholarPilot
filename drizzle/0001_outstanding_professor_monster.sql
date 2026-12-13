ALTER TABLE "facts" ADD COLUMN "evidence" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "facts" ADD COLUMN "confidence" varchar(8) DEFAULT 'medium' NOT NULL;