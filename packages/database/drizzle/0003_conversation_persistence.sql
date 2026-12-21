CREATE TABLE "pei"."conversations" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"project_id" text NOT NULL,
	"title" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversations_workspace_project_id_uq" UNIQUE("workspace_id","project_id","id"),
	CONSTRAINT "conversations_workspace_project_fk" FOREIGN KEY ("workspace_id","project_id") REFERENCES "pei"."projects"("workspace_id","id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "conversations_status_check" CHECK ("pei"."conversations"."status" in ('active', 'archived')),
	CONSTRAINT "conversations_title_check" CHECK ("pei"."conversations"."title" is null or (char_length("pei"."conversations"."title") between 1 and 200 and "pei"."conversations"."title" ~ '^[[:space:]]*[^[:space:]]'))
);
--> statement-breakpoint
CREATE TABLE "pei"."conversation_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"project_id" text NOT NULL,
	"conversation_id" text NOT NULL,
	"role" text NOT NULL,
	"content" text NOT NULL,
	"client_message_id" text,
	"in_reply_to_message_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_messages_workspace_conversation_id_uq" UNIQUE("workspace_id","project_id","conversation_id","id"),
	CONSTRAINT "conversation_messages_workspace_conversation_fk" FOREIGN KEY ("workspace_id","project_id","conversation_id") REFERENCES "pei"."conversations"("workspace_id","project_id","id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "conversation_messages_role_check" CHECK ("pei"."conversation_messages"."role" in ('user', 'assistant', 'tool')),
	CONSTRAINT "conversation_messages_content_check" CHECK (char_length("pei"."conversation_messages"."content") between 1 and 40000 and "pei"."conversation_messages"."content" ~ '^[[:space:]]*[^[:space:]]')
);
--> statement-breakpoint
CREATE INDEX "conversations_workspace_project_created_idx" ON "pei"."conversations" USING btree ("workspace_id","project_id","created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_messages_client_id_uq" ON "pei"."conversation_messages" USING btree ("workspace_id","project_id","conversation_id","client_message_id");
--> statement-breakpoint
CREATE INDEX "conversation_messages_chronology_idx" ON "pei"."conversation_messages" USING btree ("workspace_id","project_id","conversation_id","created_at","id");
))
);
--> statement-breakpoint
CREATE TABLE "pei"."conversation_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"project_id" text NOT NULL,
	"conversation_id" text NOT NULL,
	"role" text NOT NULL,
	"content" text NOT NULL,
	"client_message_id" text,
	"in_reply_to_message_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_messages_workspace_conversation_id_uq" UNIQUE("workspace_id","project_id","conversation_id","id"),
	CONSTRAINT "conversation_messages_workspace_conversation_fk" FOREIGN KEY ("workspace_id","project_id","conversation_id") REFERENCES "pei"."conversations"("workspace_id","project_id","id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "conversation_messages_role_check" CHECK ("pei"."conversation_messages"."role" in ('user', 'assistant', 'tool')),
	CONSTRAINT "conversation_messages_content_check" CHECK (char_length("pei"."conversation_messages"."content") between 1 and 40000 and length(btrim("pei"."conversation_messages"."content")) > 0)
);
--> statement-breakpoint
CREATE INDEX "conversations_workspace_project_created_idx" ON "pei"."conversations" USING btree ("workspace_id","project_id","created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_messages_client_id_uq" ON "pei"."conversation_messages" USING btree ("workspace_id","project_id","conversation_id","client_message_id");
--> statement-breakpoint
CREATE INDEX "conversation_messages_chronology_idx" ON "pei"."conversation_messages" USING btree ("workspace_id","project_id","conversation_id","created_at","id");
)
);
--> statement-breakpoint
CREATE INDEX "conversations_workspace_project_created_idx" ON "pei"."conversations" USING btree ("workspace_id","project_id","created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_messages_client_id_uq" ON "pei"."conversation_messages" USING btree ("workspace_id","project_id","conversation_id","client_message_id");
--> statement-breakpoint
CREATE INDEX "conversation_messages_chronology_idx" ON "pei"."conversation_messages" USING btree ("workspace_id","project_id","conversation_id","created_at","id");
))
);
--> statement-breakpoint
CREATE TABLE "pei"."conversation_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"project_id" text NOT NULL,
	"conversation_id" text NOT NULL,
	"role" text NOT NULL,
	"content" text NOT NULL,
	"client_message_id" text,
	"in_reply_to_message_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_messages_workspace_conversation_id_uq" UNIQUE("workspace_id","project_id","conversation_id","id"),
	CONSTRAINT "conversation_messages_workspace_conversation_fk" FOREIGN KEY ("workspace_id","project_id","conversation_id") REFERENCES "pei"."conversations"("workspace_id","project_id","id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "conversation_messages_role_check" CHECK ("pei"."conversation_messages"."role" in ('user', 'assistant', 'tool')),
	CONSTRAINT "conversation_messages_content_check" CHECK (char_length("pei"."conversation_messages"."content") between 1 and 40000 and length(btrim("pei"."conversation_messages"."content")) > 0)
);
--> statement-breakpoint
CREATE INDEX "conversations_workspace_project_created_idx" ON "pei"."conversations" USING btree ("workspace_id","project_id","created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_messages_client_id_uq" ON "pei"."conversation_messages" USING btree ("workspace_id","project_id","conversation_id","client_message_id");
--> statement-breakpoint
CREATE INDEX "conversation_messages_chronology_idx" ON "pei"."conversation_messages" USING btree ("workspace_id","project_id","conversation_id","created_at","id");
