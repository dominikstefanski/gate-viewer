import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { TranscriptEvent } from "@/lib/ingest/results-schema";
import type { Db } from "../client";
import { assertionResults, judgeVerdicts, runs, scenarios, toolCalls, trials } from "../schema";

/**
 * Postgres text cannot hold U+0000, so a URL that carries one (%00) would make the query
 * fail with a 500. No stored id can contain it, so such a lookup simply matches nothing.
 */
export function unmatchable(...ids: string[]): boolean {
  return ids.some((id) => id.includes("\u0000"));
}

export type RunSummary = {
  id: string;
  agentLabel: string;
  judgeLabel: string | null;
  startedAt: Date;
  finishedAt: Date;
  trialsPerScenario: number;
  suiteTrials: number;
  suitePasses: number;
  confidence: number;
  minLowerBound: number;
  suiteMinLowerBound: number;
  onDisagreement: string;
  gatePassed: boolean;
  gateReasons: string[];
  scenarioCount: number;
  failedScenarios: number;
  disputedTrials: number;
};

const summaryColumns = {
  id: runs.id,
  agentLabel: runs.agentLabel,
  judgeLabel: runs.judgeLabel,
  startedAt: runs.startedAt,
  finishedAt: runs.finishedAt,
  trialsPerScenario: runs.trialsPerScenario,
  suiteTrials: runs.suiteTrials,
  suitePasses: runs.suitePasses,
  confidence: runs.confidence,
  minLowerBound: runs.minLowerBound,
  suiteMinLowerBound: runs.suiteMinLowerBound,
  onDisagreement: runs.onDisagreement,
  gatePassed: runs.gatePassed,
  gateReasons: runs.gateReasons,
  // Correlated subqueries keep this one round trip; each hits a primary-key prefix. The
  // outer columns are written as literal SQL: drizzle renders a column reference unqualified in a
  // select, and inside "from trials t" an unqualified id would silently bind to t.id.
  scenarioCount: sql<number>`(select count(*)::int from ${scenarios} s where s.run_id = runs.id)`,
  failedScenarios: sql<number>`(select count(*)::int from ${scenarios} s where s.run_id = runs.id and not s.gate_passed)`,
  disputedTrials: sql<number>`(select count(*)::int from ${trials} t where t.run_id = runs.id and t.status = 'disputed')`,
};

/** The run list and the compare pickers show at most this many runs, newest first. */
export const RUN_LIST_LIMIT = 200;

export async function listRuns(db: Db, limit = RUN_LIST_LIMIT): Promise<RunSummary[]> {
  return db
    .select(summaryColumns)
    .from(runs)
    .orderBy(desc(runs.startedAt), desc(runs.ingestedAt))
    .limit(limit);
}

export async function getRun(db: Db, runId: string): Promise<RunSummary | null> {
  if (unmatchable(runId)) return null;
  const [row] = await db.select(summaryColumns).from(runs).where(eq(runs.id, runId));
  return row ?? null;
}

export type ScenarioRow = {
  scenarioId: string;
  position: number;
  description: string;
  tags: string[];
  trials: number;
  passes: number;
  disputed: number;
  judgeErrors: number;
  gatePassed: boolean;
  /** Lowest-numbered trial that does not count as a pass, for "open the failure" links. */
  firstFailingTrial: number | null;
  /** Status of every trial in trial order, for the per-trial marks. */
  trialStatuses: TrialStub["status"][];
  codeFailJudgePass: number;
  codePassJudgeFail: number;
};

export async function listScenarios(db: Db, runId: string): Promise<ScenarioRow[]> {
  if (unmatchable(runId)) return [];
  return db
    .select({
      scenarioId: scenarios.scenarioId,
      position: scenarios.position,
      description: scenarios.description,
      tags: scenarios.tags,
      trials: scenarios.trials,
      passes: scenarios.passes,
      disputed: scenarios.disputed,
      judgeErrors: scenarios.judgeErrors,
      gatePassed: scenarios.gatePassed,
      firstFailingTrial: sql<number | null>`(
        select min(t.trial_index) from ${trials} t
        where t.run_id = scenarios.run_id and t.scenario_id = scenarios.scenario_id
          and not t.counts_as_pass
      )`,
      trialStatuses: sql<TrialStub["status"][]>`(
        select coalesce(array_agg(t.status::text order by t.trial_index), '{}') from ${trials} t
        where t.run_id = scenarios.run_id and t.scenario_id = scenarios.scenario_id
      )`,
      codeFailJudgePass: sql<number>`(
        select count(*)::int from ${trials} t
        where t.run_id = scenarios.run_id and t.scenario_id = scenarios.scenario_id
          and t.disagreement = 'code_fail_judge_pass'
      )`,
      codePassJudgeFail: sql<number>`(
        select count(*)::int from ${trials} t
        where t.run_id = scenarios.run_id and t.scenario_id = scenarios.scenario_id
          and t.disagreement = 'code_pass_judge_fail'
      )`,
    })
    .from(scenarios)
    .where(eq(scenarios.runId, runId))
    .orderBy(asc(scenarios.position));
}

export type TrialStub = {
  trialIndex: number;
  status: "pass" | "fail" | "disputed" | "judge_error";
  disagreement: string | null;
};

export type TrialDetail = {
  runId: string;
  scenario: {
    scenarioId: string;
    description: string;
    turns: string[];
    rubric: string | null;
    expect: unknown[];
    trials: number;
    passes: number;
    gatePassed: boolean;
  };
  trial: {
    id: number;
    trialIndex: number;
    seed: string;
    status: TrialStub["status"];
    disagreement: string | null;
    codePassed: boolean;
    countsAsPass: boolean;
    error: string | null;
    transcript: TranscriptEvent[];
    finalState: Record<string, unknown>;
  };
  toolCalls: {
    callIndex: number;
    turn: number;
    callId: string;
    name: string;
    args: Record<string, unknown>;
    result: unknown;
    isError: boolean;
    errorKind: string | null;
    injectedFault: boolean;
  }[];
  assertions: {
    position: number;
    kind: string;
    passed: boolean;
    message: string;
    expected: unknown;
    actual: unknown;
    diff: string[];
  }[];
  verdict: {
    passed: boolean | null;
    reason: string;
    citedTurn: number | null;
    judge: string;
    error: string | null;
  } | null;
  siblings: TrialStub[];
};

export async function getTrial(
  db: Db,
  runId: string,
  scenarioId: string,
  trialIndex: number,
): Promise<TrialDetail | null> {
  if (unmatchable(runId, scenarioId)) return null;
  const [head] = await db
    .select({
      trial: trials,
      scenario: {
        scenarioId: scenarios.scenarioId,
        description: scenarios.description,
        turns: scenarios.turns,
        rubric: scenarios.rubric,
        expect: scenarios.expect,
        trials: scenarios.trials,
        passes: scenarios.passes,
        gatePassed: scenarios.gatePassed,
      },
    })
    .from(trials)
    .innerJoin(
      scenarios,
      and(eq(scenarios.runId, trials.runId), eq(scenarios.scenarioId, trials.scenarioId)),
    )
    .where(
      and(
        eq(trials.runId, runId),
        eq(trials.scenarioId, scenarioId),
        eq(trials.trialIndex, trialIndex),
      ),
    );
  if (!head) return null;

  const [calls, asserts, verdicts, siblings] = await Promise.all([
    db
      .select()
      .from(toolCalls)
      .where(eq(toolCalls.trialId, head.trial.id))
      .orderBy(asc(toolCalls.callIndex)),
    db
      .select()
      .from(assertionResults)
      .where(eq(assertionResults.trialId, head.trial.id))
      .orderBy(asc(assertionResults.position)),
    db.select().from(judgeVerdicts).where(eq(judgeVerdicts.trialId, head.trial.id)),
    db
      .select({
        trialIndex: trials.trialIndex,
        status: trials.status,
        disagreement: trials.disagreement,
      })
      .from(trials)
      .where(and(eq(trials.runId, runId), eq(trials.scenarioId, scenarioId)))
      .orderBy(asc(trials.trialIndex)),
  ]);

  const t = head.trial;
  const v = verdicts[0];
  return {
    runId,
    scenario: { ...head.scenario, expect: head.scenario.expect as unknown[] },
    trial: {
      id: t.id,
      trialIndex: t.trialIndex,
      seed: t.seed,
      status: t.status,
      disagreement: t.disagreement,
      codePassed: t.codePassed,
      countsAsPass: t.countsAsPass,
      error: t.error,
      transcript: t.transcript as TranscriptEvent[],
      finalState: t.finalState as Record<string, unknown>,
    },
    toolCalls: calls.map((c) => ({
      callIndex: c.callIndex,
      turn: c.turn,
      callId: c.callId,
      name: c.name,
      args: c.args as Record<string, unknown>,
      result: c.result,
      isError: c.isError,
      errorKind: c.errorKind,
      injectedFault: c.injectedFault,
    })),
    assertions: asserts.map((a) => ({
      position: a.position,
      kind: a.kind,
      passed: a.passed,
      message: a.message,
      expected: a.expected,
      actual: a.actual,
      diff: a.diff,
    })),
    verdict: v
      ? {
          passed: v.passed,
          reason: v.reason,
          citedTurn: v.citedTurn,
          judge: v.judge,
          error: v.error,
        }
      : null,
    siblings,
  };
}

/**
 * Default trial for one side of a scenario comparison: the lowest-numbered trial whose
 * pass/fail matches `preferPass`, falling back to the lowest-numbered trial overall.
 */
export async function pickTrial(
  db: Db,
  runId: string,
  scenarioId: string,
  preferPass: boolean,
): Promise<number | null> {
  if (unmatchable(runId, scenarioId)) return null;
  const [row] = await db
    .select({ trialIndex: trials.trialIndex })
    .from(trials)
    .where(and(eq(trials.runId, runId), eq(trials.scenarioId, scenarioId)))
    .orderBy(desc(sql`${trials.countsAsPass} = ${preferPass}`), asc(trials.trialIndex))
    .limit(1);
  return row?.trialIndex ?? null;
}
