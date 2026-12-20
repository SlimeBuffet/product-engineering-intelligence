CREATE TABLE "pei"."project_repositories" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"project_id" text NOT NULL,
	"provider" text NOT NULL,
	"repository_url" text NOT NULL,
	"external_id" text,
	"default_branch" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_repositories_provider_check" CHECK ("pei"."project_repositories"."provider" = 'github')
);
--> statement-breakpoint
CREATE TABLE "pei"."projects" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "projects_workspace_id_id_uq" UNIQUE("workspace_id","id"),
	CONSTRAINT "projects_status_check" CHECK ("pei"."projects"."status" in ('active', 'archived'))
);
--> statement-breakpoint
CREATE TABLE "pei"."workspace_memberships" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"actor_id" text NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_memberships_role_check" CHECK ("pei"."workspace_memberships"."role" in ('owner', 'admin', 'member'))
);
--> statement-breakpoint
CREATE TABLE "pei"."workspaces" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspaces_status_check" CHECK ("pei"."workspaces"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
ALTER TABLE "pei"."project_repositories" ADD CONSTRAINT "project_repositories_workspace_project_fk" FOREIGN KEY ("workspace_id","project_id") REFERENCES "pei"."projects"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pei"."projects" ADD CONSTRAINT "projects_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "pei"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pei"."workspace_memberships" ADD CONSTRAINT "workspace_memberships_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "pei"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "project_repositories_project_provider_url_uq" ON "pei"."project_repositories" USING btree ("workspace_id","project_id","provider","repository_url");--> statement-breakpoint
CREATE INDEX "project_repositories_workspace_project_idx" ON "pei"."project_repositories" USING btree ("workspace_id","project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "projects_workspace_slug_uq" ON "pei"."projects" USING btree ("workspace_id","slug");--> statement-breakpoint
CREATE INDEX "projects_workspace_status_idx" ON "pei"."projects" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_memberships_workspace_actor_uq" ON "pei"."workspace_memberships" USING btree ("workspace_id","actor_id");--> statement-breakpoint
CREATE INDEX "workspace_memberships_actor_idx" ON "pei"."workspace_memberships" USING btree ("actor_id");--> statement-breakpoint
