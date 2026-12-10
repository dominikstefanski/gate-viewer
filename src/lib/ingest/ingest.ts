import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import {
  assertionResults,
  judgeVerdicts,
  runs,
  scenarios,
  toolCalls,
  trials,
} from "@/lib/db/schema";
import { countsAsPass } from "@/lib/gate-policy";
import type { RunResults } from "./results-schema";

export type IngestOutcome =
  | { status: "created"; runId: string; trials: number }
  | { status: "unchanged"; runId: string }
  | { status: "conflict"; runId: string };

/** JSON with object keys sorted, so the hash ignores key order and whitespace. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function contentHash(run: RunResults): string {
  return createHash("sha256").update(canonicalJson(run)).digest("hex");
}

// Stays well under Postgres' 65,535 bind parameters per statement for the widest table.
const CHUNK = 1000;

function chunks<T>(rows: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += CHUNK) out.push(rows.slice(i, i + CHUNK));
  return out;
}

/**
 * Stores a validated run. Idempotent on run_id: re-posting the same document is a no-op,
 * and posting a different document under an existing id is reported as a conflict rather
 * than silently overwriting history a comparison may already be linked to.
 *
 * Everything happens in one transaction. A concurrent upload of the same id blocks on the
 * runs primary key until this one commits, then takes the "already exists" branch.
 */
export async function ingestRun(db: Db, run: RunResults): Promise<IngestOutcome> {
  const hash = contentHash(run);
  const policy = run.config.gate.on_disagreement;

  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(runs)
      .values({
        id: run.run_id,
        schemaVersion: run.schema_version,
        contentHash: hash,
        agentLabel: run.agent.label,
        judgeLabel: run.judge?.label ?? null,
        startedAt: new Date(run.started_at),
        finishedAt: new Date(run.finished_at),
        trialsPerScenario: run.config.trials_per_scenario,
        baseSeed: run.config.base_seed,
        minLowerBound: run.config.gate.min_lower_bound,
        suiteMinLowerBound: run.config.gate.suite_min_lower_bound,
        confidence: run.config.gate.confidence,
        onDisagreement: policy,
        gatePassed: run.gate.passed,
        gateReasons: run.gate.reasons,
        suiteTrials: run.gate.suite.trials,
        suitePasses: run.gate.suite.passes,
        metadata: run.metadata,
      })
      .onConflictDoNothing({ target: runs.id })
      .returning({ id: runs.id });

    if (inserted.length === 0) {
      const [existing] = await tx
        .select({ hash: runs.contentHash })
        .from(runs)
        .where(eq(runs.id, run.run_id));
      return existing?.hash === hash
        ? { status: "unchanged", runId: run.run_id }
        : { status: "conflict", runId: run.run_id };
    }

    for (const batch of chunks(run.scenarios.map((s, position) => ({ s, position })))) {
      await tx.insert(scenarios).values(
        batch.map(({ s, position }) => ({
          runId: run.run_id,
          scenarioId: s.id,
          position,
          description: s.description,
          toolset: s.toolset,
          source: s.source,
          tags: s.tags,
          turns: s.turns,
          rubric: s.rubric,
          expect: s.expect,
          trials: s.summary.trials,
          passes: s.summary.passes,
          disputed: s.summary.disputed,
          judgeErrors: s.summary.judge_errors,
          gatePassed: s.summary.gate_passed,
        })),
      );
    }

    // Trial ids come back with their natural key, so children are matched by key rather
    // than by relying on RETURNING preserving VALUES order.
    const trialIds = new Map<string, number>();
    const key = (scenarioId: string, trialIndex: number) => `${scenarioId}\u0000${trialIndex}`;
    for (const batch of chunks(run.trials)) {
      const rows = await tx
        .insert(trials)
        .values(
          batch.map((t) => ({
            runId: run.run_id,
            scenarioId: t.scenario_id,
            trialIndex: t.trial,
            seed: t.seed,
            status: t.status,
            disagreement: t.disagreement,
            codePassed: t.code_passed,
            countsAsPass: countsAsPass(t.status, t.disagreement, policy),
            error: t.error,
            transcript: t.transcript,
            finalState: t.final_state,
          })),
        )
        .returning({ id: trials.id, scenarioId: trials.scenarioId, trialIndex: trials.trialIndex });
      for (const r of rows) trialIds.set(key(r.scenarioId, r.trialIndex), r.id);
    }

    const idOf = (t: RunResults["trials"][number]) => {
      const id = trialIds.get(key(t.scenario_id, t.trial));
      if (id === undefined) throw new Error(`trial ${t.scenario_id}#${t.trial} was not inserted`);
      return id;
    };

    const callRows = run.trials.flatMap((t) =>
      t.tool_calls.map((c) => ({
        trialId: idOf(t),
        callIndex: c.index,
        turn: c.turn,
        callId: c.id,
        name: c.name,
        args: c.args,
        result: c.result ?? null,
        isError: c.is_error,
        errorKind: c.error_kind,
        injectedFault: c.injected_fault,
      })),
    );
    for (const batch of chunks(callRows)) await tx.insert(toolCalls).values(batch);

    const assertionRows = run.trials.flatMap((t) =>
      t.assertions.map((a, position) => ({
        trialId: idOf(t),
        position,
        kind: a.kind,
        passed: a.passed,
        message: a.message,
        expected: a.expected ?? null,
        actual: a.actual ?? null,
        diff: a.diff,
      })),
    );
    for (const batch of chunks(assertionRows)) await tx.insert(assertionResults).values(batch);

    const verdictRows = run.trials.flatMap((t) =>
      t.judge_verdict
        ? [
            {
              trialId: idOf(t),
              passed: t.judge_verdict.passed,
              reason: t.judge_verdict.reason,
              citedTurn: t.judge_verdict.cited_turn,
              judge: t.judge_verdict.judge,
              error: t.judge_verdict.error,
            },
          ]
        : [],
    );
    for (const batch of chunks(verdictRows)) await tx.insert(judgeVerdicts).values(batch);

    return { status: "created", runId: run.run_id, trials: run.trials.length };
  });
}
