CREATE TYPE "public"."assertion_kind" AS ENUM('tool_called', 'tool_not_called', 'tool_order', 'final_state', 'agent_error');--> statement-breakpoint
CREATE TYPE "public"."disagreement" AS ENUM('code_pass_judge_fail', 'code_fail_judge_pass');--> statement-breakpoint
CREATE TYPE "public"."disagreement_policy" AS ENUM('fail', 'code', 'judge');--> statement-breakpoint
CREATE TYPE "public"."trial_status" AS ENUM('pass', 'fail', 'disputed', 'judge_error');--> statement-breakpoint
CREATE TABLE "assertion_results" (
	"trial_id" bigint NOT NULL,
	"position" integer NOT NULL,
	"kind" "assertion_kind" NOT NULL,
	"passed" boolean NOT NULL,
	"message" text NOT NULL,
	"expected" jsonb,
	"actual" jsonb,
	"diff" text[] NOT NULL,
	CONSTRAINT "assertion_results_trial_id_position_pk" PRIMARY KEY("trial_id","position")
);
--> statement-breakpoint
CREATE TABLE "judge_verdicts" (
	"trial_id" bigint PRIMARY KEY NOT NULL,
	"passed" boolean,
	"reason" text NOT NULL,
	"cited_turn" integer,
	"judge" text NOT NULL,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "runs" (
	"id" text PRIMARY KEY NOT NULL,
	"schema_version" text NOT NULL,
	"content_hash" text NOT NULL,
	"agent_label" text NOT NULL,
	"judge_label" text,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone NOT NULL,
	"trials_per_scenario" integer NOT NULL,
	"base_seed" numeric(20, 0) NOT NULL,
	"min_lower_bound" double precision NOT NULL,
	"suite_min_lower_bound" double precision NOT NULL,
	"confidence" double precision NOT NULL,
	"on_disagreement" "disagreement_policy" NOT NULL,
	"gate_passed" boolean NOT NULL,
	"gate_reasons" text[] NOT NULL,
	"suite_trials" integer NOT NULL,
	"suite_passes" integer NOT NULL,
	"metadata" jsonb NOT NULL,
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scenarios" (
	"run_id" text NOT NULL,
	"scenario_id" text NOT NULL,
	"position" integer NOT NULL,
	"description" text NOT NULL,
	"toolset" text NOT NULL,
	"source" text,
	"tags" text[] NOT NULL,
	"turns" text[] NOT NULL,
	"rubric" text,
	"expect" jsonb NOT NULL,
	"trials" integer NOT NULL,
	"passes" integer NOT NULL,
	"disputed" integer NOT NULL,
	"judge_errors" integer NOT NULL,
	"gate_passed" boolean NOT NULL,
	CONSTRAINT "scenarios_run_id_scenario_id_pk" PRIMARY KEY("run_id","scenario_id")
);
--> statement-breakpoint
CREATE TABLE "tool_calls" (
	"trial_id" bigint NOT NULL,
	"call_index" integer NOT NULL,
	"turn" integer NOT NULL,
	"call_id" text NOT NULL,
	"name" text NOT NULL,
	"args" jsonb NOT NULL,
	"result" jsonb,
	"is_error" boolean NOT NULL,
	"error_kind" text,
	"injected_fault" boolean NOT NULL,
	CONSTRAINT "tool_calls_trial_id_call_index_pk" PRIMARY KEY("trial_id","call_index")
);
--> statement-breakpoint
CREATE TABLE "trials" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "trials_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"run_id" text NOT NULL,
	"scenario_id" text NOT NULL,
	"trial_index" integer NOT NULL,
	"seed" numeric(20, 0) NOT NULL,
	"status" "trial_status" NOT NULL,
	"disagreement" "disagreement",
	"code_passed" boolean NOT NULL,
	"counts_as_pass" boolean NOT NULL,
	"error" text,
	"transcript" jsonb NOT NULL,
	"final_state" jsonb NOT NULL,
	CONSTRAINT "trials_run_scenario_trial_key" UNIQUE("run_id","scenario_id","trial_index")
);
--> statement-breakpoint
ALTER TABLE "assertion_results" ADD CONSTRAINT "assertion_results_trial_id_trials_id_fk" FOREIGN KEY ("trial_id") REFERENCES "public"."trials"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "judge_verdicts" ADD CONSTRAINT "judge_verdicts_trial_id_trials_id_fk" FOREIGN KEY ("trial_id") REFERENCES "public"."trials"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scenarios" ADD CONSTRAINT "scenarios_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tool_calls" ADD CONSTRAINT "tool_calls_trial_id_trials_id_fk" FOREIGN KEY ("trial_id") REFERENCES "public"."trials"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trials" ADD CONSTRAINT "trials_run_id_scenario_id_scenarios_run_id_scenario_id_fk" FOREIGN KEY ("run_id","scenario_id") REFERENCES "public"."scenarios"("run_id","scenario_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assertion_results_failed_idx" ON "assertion_results" USING btree ("trial_id") WHERE not "assertion_results"."passed";--> statement-breakpoint
CREATE INDEX "runs_started_at_idx" ON "runs" USING btree ("started_at" DESC NULLS LAST,"ingested_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "trials_pick_idx" ON "trials" USING btree ("run_id","scenario_id","counts_as_pass","trial_index");--> statement-breakpoint
CREATE INDEX "trials_disputed_idx" ON "trials" USING btree ("run_id") WHERE "trials"."status" = 'disputed';