-- The initial workspace migration omitted this unique index even though the Drizzle schema and snapshot declare it.
-- Add it here before this branch is merged so duplicate workspace slugs cannot enter the database.
CREATE UNIQUE INDEX "workspaces_slug_uq" ON "pei"."workspaces" USING btree ("slug");
--> statement-breakpoint
CREATE TABLE "pei"."outbox_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"event_id" text NOT NULL,
	"envelope" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"available_at" timestamp with time zone NOT NULL,
	"locked_at" timestamp with time zone,
	"lease_expires_at" timestamp with time zone,
	"claim_token" text,
	"last_error" text,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "outbox_messages_status_check" CHECK ("pei"."outbox_messages"."status" in ('pending', 'processing', 'published', 'dead')),
	CONSTRAINT "outbox_messages_attempts_check" CHECK ("pei"."outbox_messages"."attempts" >= 0),
	CONSTRAINT "outbox_messages_lease_state_check" CHECK (
  ("status" = 'pending' AND "locked_at" IS NULL AND "lease_expires_at" IS NULL AND "claim_token" IS NULL AND "published_at" IS NULL)
  OR
  ("status" = 'processing' AND "attempts" > 0 AND "locked_at" IS NOT NULL AND "lease_expires_at" IS NOT NULL AND "claim_token" IS NOT NULL AND "published_at" IS NULL)
  OR
  ("status" = 'published' AND "attempts" > 0 AND "locked_at" IS NULL AND "lease_expires_at" IS NULL AND "claim_token" IS NULL AND "published_at" IS NOT NULL AND "last_error" IS NULL)
  OR
  ("status" = 'dead' AND "attempts" > 0 AND "locked_at" IS NULL AND "lease_expires_at" IS NULL AND "claim_token" IS NULL AND "published_at" IS NULL AND "last_error" IS NOT NULL)
)
);
--> statement-breakpoint
CREATE TABLE "pei"."processed_messages" (
	"consumer_name" text NOT NULL,
	"message_id" text NOT NULL,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "processed_messages_consumer_message_pk" PRIMARY KEY("consumer_name","message_id")
);
--> statement-breakpoint
CREATE TABLE "pei"."project_events" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"project_id" text NOT NULL,
	"event_type" text NOT NULL,
	"aggregate_type" text NOT NULL,
	"aggregate_id" text NOT NULL,
	"correlation_id" text NOT NULL,
	"causation_id" text,
	"schema_version" text NOT NULL,
	"payload" jsonb NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	CONSTRAINT "project_events_workspace_id_id_uq" UNIQUE("workspace_id","id"),
	CONSTRAINT "project_events_event_type_check" CHECK ("pei"."project_events"."event_type" in ('project.created', 'project.updated', 'project.repository_linked'))
);
--> statement-breakpoint
ALTER TABLE "pei"."outbox_messages" ADD CONSTRAINT "outbox_messages_workspace_event_fk" FOREIGN KEY ("workspace_id","event_id") REFERENCES "pei"."project_events"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pei"."processed_messages" ADD CONSTRAINT "processed_messages_message_id_outbox_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "pei"."outbox_messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pei"."project_events" ADD CONSTRAINT "project_events_workspace_project_fk" FOREIGN KEY ("workspace_id","project_id") REFERENCES "pei"."projects"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "outbox_messages_event_uq" ON "pei"."outbox_messages" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "outbox_messages_pending_idx" ON "pei"."outbox_messages" USING btree ("status","available_at","created_at");--> statement-breakpoint
CREATE INDEX "outbox_messages_workspace_status_idx" ON "pei"."outbox_messages" USING btree ("workspace_id","status","created_at");--> statement-breakpoint
CREATE INDEX "processed_messages_message_idx" ON "pei"."processed_messages" USING btree ("message_id");--> statement-breakpoint
CREATE INDEX "project_events_workspace_project_occurred_idx" ON "pei"."project_events" USING btree ("workspace_id","project_id","occurred_at");--> statement-breakpoint
CREATE INDEX "project_events_correlation_idx" ON "pei"."project_events" USING btree ("correlation_id");--> statement-breakpoint
CREATE OR REPLACE FUNCTION pei.reject_project_event_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  RAISE EXCEPTION 'project_events is append-only'
    USING ERRCODE = '55000';
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER project_events_no_update_or_delete
BEFORE UPDATE OR DELETE ON pei.project_events
FOR EACH ROW EXECUTE FUNCTION pei.reject_project_event_mutation();
--> statement-breakpoint
CREATE TRIGGER project_events_no_truncate
BEFORE TRUNCATE ON pei.project_events
FOR EACH STATEMENT EXECUTE FUNCTION pei.reject_project_event_mutation();
