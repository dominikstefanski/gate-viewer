import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  doublePrecision,
  foreignKey,
  index,
  integer,
  json,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";
import { DISAGREEMENT_POLICIES, DISAGREEMENTS, TRIAL_STATUSES } from "@/lib/gate-policy";

/*
 * Normalisation rule of thumb: anything the app filters, joins, aggregates or compares on
 * gets a column; anything only ever rendered whole for one trial stays JSONB. So tool
 * calls and assertions are rows (the compare query walks tool calls; run pages count
 * failing assertions), while the transcript, final_state and scenario `expect` blocks
 * are JSON documents read back verbatim. Tool-call args are jsonb because the compare
 * query tests them for equality; the display-only documents are plain json.
 */

export const trialStatus = pgEnum("trial_status", TRIAL_STATUSES);
export const disagreement = pgEnum("disagreement", DISAGREEMENTS);
export const disagreementPolicy = pgEnum("disagreement_policy", DISAGREEMENT_POLICIES);
export const assertionKind = pgEnum("assertion_kind", [
  "tool_called",
  "tool_not_called",
  "tool_order",
  "final_state",
  "agent_error",
]);

export const runs = pgTable(
  "runs",
  {
    id: text("id").primaryKey(),
    schemaVersion: text("schema_version").notNull(),
    // SHA-256 of the canonicalised validated document: same id + same hash is a no-op
    // re-upload, same id + different hash is a conflict.
    contentHash: text("content_hash").notNull(),
    agentLabel: text("agent_label").notNull(),
    judgeLabel: text("judge_label"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }).notNull(),
    trialsPerScenario: integer("trials_per_scenario").notNull(),
    baseSeed: numeric("base_seed", { precision: 20, scale: 0 }).notNull(),
    minLowerBound: doublePrecision("min_lower_bound").notNull(),
    suiteMinLowerBound: doublePrecision("suite_min_lower_bound").notNull(),
    confidence: doublePrecision("confidence").notNull(),
    onDisagreement: disagreementPolicy("on_disagreement").notNull(),
    gatePassed: boolean("gate_passed").notNull(),
    gateReasons: text("gate_reasons").array().notNull(),
    suiteTrials: integer("suite_trials").notNull(),
    suitePasses: integer("suite_passes").notNull(),
    metadata: jsonb("metadata").notNull(),
    ingestedAt: timestamp("ingested_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // The run list is ordered newest first; agent-gate timestamps have second precision,
    // so ingestion time breaks ties between runs started in the same second.
    index("runs_started_at_idx").on(t.startedAt.desc(), t.ingestedAt.desc()),
  ],
);

export const scenarios = pgTable(
  "scenarios",
  {
    runId: text("run_id")
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    scenarioId: text("scenario_id").notNull(),
    position: integer("position").notNull(),
    description: text("description").notNull(),
    toolset: text("toolset").notNull(),
    source: text("source"),
    tags: text("tags").array().notNull(),
    turns: text("turns").array().notNull(),
    rubric: text("rubric"),
    expect: json("expect").notNull(),
    trials: integer("trials").notNull(),
    passes: integer("passes").notNull(),
    disputed: integer("disputed").notNull(),
    judgeErrors: integer("judge_errors").notNull(),
    gatePassed: boolean("gate_passed").notNull(),
  },
  // (run_id, scenario_id) serves both "all scenarios of a run" and the compare join.
  (t) => [primaryKey({ columns: [t.runId, t.scenarioId] })],
);

export const trials = pgTable(
  "trials",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    runId: text("run_id").notNull(),
    scenarioId: text("scenario_id").notNull(),
    trialIndex: integer("trial_index").notNull(),
    seed: numeric("seed", { precision: 20, scale: 0 }).notNull(),
    status: trialStatus("status").notNull(),
    disagreement: disagreement("disagreement"),
    codePassed: boolean("code_passed").notNull(),
    // Derived at ingest from status + the run's on_disagreement policy, so "passing trial"
    // is a plain boolean in every query instead of a repeated CASE.
    countsAsPass: boolean("counts_as_pass").notNull(),
    error: text("error"),
    // json, not jsonb: these are only ever rendered, and json keeps the key order the
    // agent produced, which jsonb normalises away.
    transcript: json("transcript").notNull(),
    finalState: json("final_state").notNull(),
  },
  (t) => [
    unique("trials_run_scenario_trial_key").on(t.runId, t.scenarioId, t.trialIndex),
    foreignKey({
      columns: [t.runId, t.scenarioId],
      foreignColumns: [scenarios.runId, scenarios.scenarioId],
    }).onDelete("cascade"),
    // Compare picks "first passing / first failing trial of scenario S" per run.
    index("trials_pick_idx").on(t.runId, t.scenarioId, t.countsAsPass, t.trialIndex),
    index("trials_disputed_idx").on(t.runId).where(sql`${t.status} = 'disputed'`),
  ],
);

export const toolCalls = pgTable(
  "tool_calls",
  {
    trialId: bigint("trial_id", { mode: "number" })
      .notNull()
      .references(() => trials.id, { onDelete: "cascade" }),
    callIndex: integer("call_index").notNull(),
    turn: integer("turn").notNull(),
    callId: text("call_id").notNull(),
    name: text("name").notNull(),
    args: jsonb("args").notNull(),
    result: json("result"),
    isError: boolean("is_error").notNull(),
    errorKind: text("error_kind"),
    injectedFault: boolean("injected_fault").notNull(),
  },
  (t) => [primaryKey({ columns: [t.trialId, t.callIndex] })],
);

export const assertionResults = pgTable(
  "assertion_results",
  {
    trialId: bigint("trial_id", { mode: "number" })
      .notNull()
      .references(() => trials.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    kind: assertionKind("kind").notNull(),
    passed: boolean("passed").notNull(),
    message: text("message").notNull(),
    expected: json("expected"),
    actual: json("actual"),
    diff: text("diff").array().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.trialId, t.position] }),
    index("assertion_results_failed_idx").on(t.trialId).where(sql`not ${t.passed}`),
  ],
);

export const judgeVerdicts = pgTable("judge_verdicts", {
  trialId: bigint("trial_id", { mode: "number" })
    .primaryKey()
    .references(() => trials.id, { onDelete: "cascade" }),
  passed: boolean("passed"),
  reason: text("reason").notNull(),
  citedTurn: integer("cited_turn"),
  judge: text("judge").notNull(),
  error: text("error"),
});
