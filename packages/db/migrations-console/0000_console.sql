-- The console's own tables: who the customers are, what they may use, what
-- they used and what it cost them. Applied by the console's api only, after
-- the dashboard's migrations, whose `users` table they build on. A dashboard
-- never runs this folder, so no deployment of it carries these tables.

CREATE TABLE "plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(32) NOT NULL,
	"name" varchar(64) NOT NULL,
	"requests_per_second" integer NOT NULL,
	"requests_per_day" integer NOT NULL,
	"metered" boolean DEFAULT true NOT NULL,
	"signup_credits" bigint DEFAULT 0 NOT NULL,
	"max_apps" integer DEFAULT 10 NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "plans_slug_unique" UNIQUE("slug"),
	CONSTRAINT "plans_limits_check" CHECK ("requests_per_second" > 0 AND "requests_per_day" > 0 AND "max_apps" > 0 AND "signup_credits" >= 0),
	CONSTRAINT "plans_default_check" CHECK (NOT ("is_default" AND "archived_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "plans_one_default" ON "plans" ("is_default") WHERE "is_default";
--> statement-breakpoint
CREATE TABLE "customers" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"plan_id" uuid NOT NULL,
	"override_requests_per_second" integer,
	"override_requests_per_day" integer,
	"override_note" text,
	"suspended_at" timestamp with time zone,
	"suspended_reason" text,
	"metered_since" timestamp with time zone,
	"credit_balance" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE restrict,
	CONSTRAINT "customers_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE restrict,
	CONSTRAINT "customers_override_check" CHECK (("override_requests_per_second" IS NULL OR "override_requests_per_second" > 0) AND ("override_requests_per_day" IS NULL OR "override_requests_per_day" > 0))
);
--> statement-breakpoint
CREATE TABLE "apps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" varchar(80) NOT NULL,
	"description" varchar(280),
	"key_sealed" text NOT NULL,
	"key_hash" char(64) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"key_replaced_at" timestamp with time zone,
	"blocked_at" timestamp with time zone,
	"blocked_reason" text,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "apps_user_id_customers_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "customers"("user_id") ON DELETE restrict,
	CONSTRAINT "apps_key_hash_unique" UNIQUE("key_hash"),
	CONSTRAINT "apps_key_hash_check" CHECK ("key_hash" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
CREATE UNIQUE INDEX "apps_user_name_unique" ON "apps" ("user_id", lower("name")) WHERE "deleted_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "apps_user_idx" ON "apps" ("user_id");
--> statement-breakpoint
-- Written by the usage rollup alone, which replaces a row whole each time it
-- reads an hour again. `request_count` counts what reached a router,
-- `call_count` the calls after a batch is split, and `method_breakdown` holds
-- calls per method.
CREATE TABLE "usage_hourly" (
	"app_id" uuid NOT NULL,
	"chain" varchar(64) NOT NULL,
	"hour_bucket" timestamp with time zone NOT NULL,
	"request_count" bigint DEFAULT 0 NOT NULL,
	"call_count" bigint DEFAULT 0 NOT NULL,
	"success_count" bigint DEFAULT 0 NOT NULL,
	"failed_call_count" bigint DEFAULT 0 NOT NULL,
	"cache_hit_count" bigint DEFAULT 0 NOT NULL,
	"batch_count" bigint DEFAULT 0 NOT NULL,
	"latency_ms_sum" bigint DEFAULT 0 NOT NULL,
	"latency_ms_max" bigint DEFAULT 0 NOT NULL,
	"latency_hist" bigint[] DEFAULT '{0,0,0,0,0,0,0,0,0,0,0,0}' NOT NULL,
	"method_breakdown" jsonb DEFAULT '{}' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usage_hourly_pk" PRIMARY KEY("app_id","chain","hour_bucket"),
	CONSTRAINT "usage_hourly_app_id_apps_id_fk" FOREIGN KEY ("app_id") REFERENCES "apps"("id") ON DELETE restrict,
	CONSTRAINT "usage_hourly_hist_check" CHECK (cardinality("latency_hist") = 12)
);
--> statement-breakpoint
CREATE INDEX "usage_hourly_hour_idx" ON "usage_hourly" ("hour_bucket");
--> statement-breakpoint
-- What each customer was given and charged, one row per event and never
-- changed: an hour whose count grew gets a second row for the difference.
CREATE TABLE "credit_ledger" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" varchar(16) NOT NULL,
	"credits" bigint NOT NULL,
	"hour_bucket" timestamp with time zone,
	"source_ref" varchar(128),
	"note" text,
	"actor_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credit_ledger_user_id_customers_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "customers"("user_id") ON DELETE restrict,
	CONSTRAINT "credit_ledger_source_ref_unique" UNIQUE("source_ref"),
	CONSTRAINT "credit_ledger_kind_check" CHECK ("kind" IN ('grant', 'top_up', 'usage', 'correction')),
	CONSTRAINT "credit_ledger_sign_check" CHECK (("kind" = 'usage' AND "credits" < 0 AND "hour_bucket" IS NOT NULL) OR ("kind" IN ('grant', 'top_up') AND "credits" > 0 AND "hour_bucket" IS NULL) OR ("kind" = 'correction' AND "credits" <> 0 AND "hour_bucket" IS NULL))
);
--> statement-breakpoint
CREATE INDEX "credit_ledger_user_idx" ON "credit_ledger" ("user_id", "id" DESC);
--> statement-breakpoint
CREATE INDEX "credit_ledger_usage_idx" ON "credit_ledger" ("hour_bucket", "user_id") WHERE "kind" = 'usage';
--> statement-breakpoint
CREATE FUNCTION "credit_ledger_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'credit_ledger rows are never changed or removed: add a correction';
END $$;
--> statement-breakpoint
CREATE TRIGGER "credit_ledger_append_only" BEFORE UPDATE OR DELETE ON "credit_ledger" FOR EACH ROW EXECUTE FUNCTION "credit_ledger_append_only"();
--> statement-breakpoint
-- What staff and customers did to an account: a plan moved, credits given, a
-- key replaced. Never a key or a digest of one.
CREATE TABLE "customer_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" uuid,
	"app_id" uuid,
	"action" varchar(64) NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"actor_email" varchar(255) NOT NULL,
	"detail" jsonb DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "customer_events_user_idx" ON "customer_events" ("user_id", "id" DESC);
