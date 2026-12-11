import { type SQL, sql } from "drizzle-orm";
import type { CompareClass } from "@/lib/compare/classify";
import type { Db } from "../client";
import { unmatchable } from "./runs";

export type ComparedScenario = {
  scenarioId: string;
  cls: CompareClass;
  basePasses: number | null;
  baseTrials: number | null;
  candPasses: number | null;
  candTrials: number | null;
  /** Representative trials, only for regressed scenarios: first passing base trial... */
  baseTrial: number | null;
  /** ...and first failing candidate trial. */
  candTrial: number | null;
  /** Index of the first tool call where those two trials differ (name or args). */
  firstDiffCall: number | null;
  /** Tool names at that index; null on the side that made fewer calls. */
  diffBaseName: string | null;
  diffCandName: string | null;
  diffBaseTurn: number | null;
  diffCandTurn: number | null;
  candDisputed: number | null;
};

/**
 * Scenario-by-scenario comparison of two runs, in one statement.
 *
 * 1. `joined` FULL OUTER JOINs the two runs' scenarios on scenario_id, so a scenario that
 *    exists on only one side survives as added/removed, and classifies each row with a
 *    CASE on the per-scenario gate result (the spec is classifyScenario() in
 *    src/lib/compare/classify.ts; an integration test checks they agree).
 * 2. For regressed rows only, two LATERAL subqueries pick the lowest-numbered passing
 *    trial in the base run and failing trial in the candidate. Each is an index seek on
 *    trials_pick_idx (run_id, scenario_id, counts_as_pass, trial_index) + LIMIT 1.
 *    The `cls = 'regressed'` test sits inside the subquery, where the planner turns it
 *    into a one-time filter; written in the ON clause it ran the index scan for every
 *    scenario and discarded the result afterwards (seen in EXPLAIN ANALYZE).
 * 3. A third LATERAL FULL JOINs those two trials' tool calls on call_index and keeps the
 *    lowest index where the name, the jsonb args or the turn differ (ORDER BY + LIMIT 1, so the
 *    tool names at that index come along). FULL JOIN makes "one trial
 *    stopped calling tools earlier" a difference too (the missing side is NULL, and
 *    IS DISTINCT FROM treats NULL vs value as different). jsonb equality ignores key
 *    order, which is what jsonEqual() reproduces on the client.
 *
 * The CASE + ORDER BY could live in TypeScript; they are here so the API, the page and
 * any ad-hoc psql session get the same answer from the same query.
 */
export function compareSql(baseRunId: string, candRunId: string): SQL {
  return sql`
    WITH joined AS (
      SELECT
        scenario_id,
        b.gate_passed AS base_passed,
        b.passes      AS base_passes,
        b.trials      AS base_trials,
        c.passes      AS cand_passes,
        c.trials      AS cand_trials,
        c.disputed    AS cand_disputed,
        CASE
          WHEN b.run_id IS NULL THEN 'added'
          WHEN c.run_id IS NULL THEN 'removed'
          WHEN b.gate_passed AND NOT c.gate_passed THEN 'regressed'
          WHEN NOT b.gate_passed AND c.gate_passed THEN 'fixed'
          WHEN b.gate_passed THEN 'still_passing'
          ELSE 'still_failing'
        END AS cls
      FROM (SELECT * FROM scenarios WHERE run_id = ${baseRunId}) b
      FULL OUTER JOIN (SELECT * FROM scenarios WHERE run_id = ${candRunId}) c USING (scenario_id)
    )
    SELECT
      j.scenario_id, j.cls, j.base_passes, j.base_trials, j.cand_passes, j.cand_trials,
      j.cand_disputed, bt.trial_index AS base_trial, ct.trial_index AS cand_trial,
      fd.call_index AS first_diff_call, fd.base_name AS diff_base_name,
      fd.cand_name AS diff_cand_name, fd.base_turn AS diff_base_turn,
      fd.cand_turn AS diff_cand_turn
    FROM joined j
    LEFT JOIN LATERAL (
      SELECT t.id, t.trial_index FROM trials t
      WHERE j.cls = 'regressed'
        AND t.run_id = ${baseRunId} AND t.scenario_id = j.scenario_id AND t.counts_as_pass
      ORDER BY t.trial_index LIMIT 1
    ) bt ON true
    LEFT JOIN LATERAL (
      SELECT t.id, t.trial_index FROM trials t
      WHERE j.cls = 'regressed'
        AND t.run_id = ${candRunId} AND t.scenario_id = j.scenario_id AND NOT t.counts_as_pass
      ORDER BY t.trial_index LIMIT 1
    ) ct ON true
    LEFT JOIN LATERAL (
      SELECT call_index, x.name AS base_name, y.name AS cand_name,
        x.turn AS base_turn, y.turn AS cand_turn
      FROM (SELECT call_index, name, args, turn FROM tool_calls WHERE trial_id = bt.id) x
      FULL JOIN (SELECT call_index, name, args, turn FROM tool_calls WHERE trial_id = ct.id) y
        USING (call_index)
      WHERE x.name IS DISTINCT FROM y.name
         OR x.args IS DISTINCT FROM y.args
         OR x.turn IS DISTINCT FROM y.turn
      ORDER BY call_index
      LIMIT 1
    ) fd ON bt.id IS NOT NULL AND ct.id IS NOT NULL
    ORDER BY
      array_position(
        ARRAY['regressed', 'fixed', 'still_failing', 'added', 'removed', 'still_passing'],
        j.cls
      ),
      j.scenario_id COLLATE "C"
  `;
}

export async function compareRuns(
  db: Db,
  baseRunId: string,
  candRunId: string,
): Promise<ComparedScenario[]> {
  if (unmatchable(baseRunId, candRunId)) return [];
  const rows = await db.execute(compareSql(baseRunId, candRunId));

  return (rows as unknown as Record<string, unknown>[]).map((r) => ({
    scenarioId: r.scenario_id as string,
    cls: r.cls as CompareClass,
    basePasses: (r.base_passes as number | null) ?? null,
    baseTrials: (r.base_trials as number | null) ?? null,
    candPasses: (r.cand_passes as number | null) ?? null,
    candTrials: (r.cand_trials as number | null) ?? null,
    candDisputed: (r.cand_disputed as number | null) ?? null,
    baseTrial: (r.base_trial as number | null) ?? null,
    candTrial: (r.cand_trial as number | null) ?? null,
    firstDiffCall: (r.first_diff_call as number | null) ?? null,
    diffBaseName: (r.diff_base_name as string | null) ?? null,
    diffCandName: (r.diff_cand_name as string | null) ?? null,
    diffBaseTurn: (r.diff_base_turn as number | null) ?? null,
    diffCandTurn: (r.diff_cand_turn as number | null) ?? null,
  }));
}
