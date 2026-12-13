CREATE TABLE "planned_tasks" (
	"id" text PRIMARY KEY NOT NULL,
	"requirement_id" text,
	"title" text NOT NULL,
	"start_by" date NOT NULL,
	"due_by" date NOT NULL,
	"lead_days" integer NOT NULL,
	"status" varchar(16) NOT NULL,
	"priority" varchar(16) NOT NULL,
	"depends_on" text[] DEFAULT '{}' NOT NULL,
	"reason" text NOT NULL,
	"action_hint" text NOT NULL,
	"completed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
