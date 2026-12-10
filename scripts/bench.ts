import { writeFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { createDb } from "../src/lib/db/client";
import { compareRuns, compareSql } from "../src/lib/db/queries/compare";
import { processUpload } from "../src/lib/ingest/process-upload";
import { wilsonInterval } from "../src/lib/stats/wilson";
import { prepareDatabase } from "../tests/support/database";
import { type FixtureName, fixtureText } from "../tests/support/fixtures";

/**
 * Measures ingest and compare-query time for the fixture runs and for a synthetic run
 * 40x larger, in a separate gate_viewer_bench database. Usage: pnpm bench
 *
 * The synthetic run repeats each fixture scenario SCALE times and each trial REPEAT
 * times, then recomputes every summary so the file still passes validation.
 */

const SCALE = 10; // 25 scenarios -> 250
const REPEAT = 4; // 5 trials -> 20 per scenario
const SAMPLES = 15;

const baseUrl = process.env.DATABASE_URL;
if (!baseUrl) throw new Error("DATABASE_URL is not set");
const url = new URL(baseUrl);
url.pathname = "/gate_viewer_bench";
await prepareDatabase(url.toString());
const { db, client } = createDb(url.toString(), { max: 2 });

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? Number.NaN;
};

async function time<T>(fn: () => Promise<T>): Promise<[number, T]> {
  const t = performance.now();
  const out = await fn();
  return [performance.now() - t, out];
}

// biome-ignore lint/suspicious/noExplicitAny: the generator edits raw documents
function enlarge(name: FixtureName, runId: string): any {
  const doc = JSON.parse(fixtureText(name));
  const confidence = doc.config.gate.confidence;
  const min = doc.config.gate.min_lower_bound;
  const scenarios = [];
  const trials = [];
  for (let k = 0; k < SCALE; k++) {
    for (const s of doc.scenarios) {
      const id = `${s.id}-${k}`;
      const own = doc.trials.filter((t: { scenario_id: string }) => t.scenario_id === s.id);
      for (let r = 0; r < REPEAT; r++) {
        for (const t of own) {
          trials.push({
            ...t,
            scenario_id: id,
            trial: r * own.length + t.trial,
            seed: t.trial + r,
          });
        }
      }
      const passes = s.summary.passes * REPEAT;
      const n = s.summary.trials * REPEAT;
      const ci = wilsonInterval(passes, n, confidence);
      scenarios.push({
        ...s,
        id,
        summary: {
          ...s.summary,
          trials: n,
          passes,
          pass_rate: passes / n,
          ci_low: ci.low,
          ci_high: ci.high,
          disputed: s.summary.disputed * REPEAT,
          judge_errors: s.summary.judge_errors * REPEAT,
          gate_passed: ci.low >= min,
        },
      });
    }
  }
  const passes = scenarios.reduce((a, s) => a + s.summary.passes, 0);
  const ci = wilsonInterval(passes, trials.length, confidence);
  return {
    ...doc,
    run_id: runId,
    config: { ...doc.config, trials_per_scenario: 5 * REPEAT },
    gate: {
      ...doc.gate,
      suite: {
        trials: trials.length,
        passes,
        pass_rate: passes / trials.length,
        ci_low: ci.low,
        ci_high: ci.high,
      },
    },
    scenarios,
    trials,
  };
}

const lines: string[] = [];
const log = (s: string) => {
  console.log(s);
  lines.push(s);
};

async function benchIngest(label: string, bodies: () => string[]) {
  const samples: number[] = [];
  const n = label.startsWith("synthetic") ? 5 : SAMPLES;
  for (let i = 0; i < n; i++) {
    await db.execute(sql`truncate runs cascade`);
    for (const body of bodies()) {
      const [ms, result] = await time(() => processUpload(db, body));
      if (result.kind !== "stored" || result.status !== "created")
        throw new Error(JSON.stringify(result).slice(0, 500));
      samples.push(ms);
    }
  }
  log(
    `${label}: median ${median(samples).toFixed(0)} ms per run (${samples.length} ingests, parse + validate + insert)`,
  );
}

async function benchCompare(label: string, base: string, cand: string) {
  await compareRuns(db, base, cand); // warm the cache and the plan
  const samples: number[] = [];
  let rows = 0;
  for (let i = 0; i < SAMPLES * 2; i++) {
    const [ms, out] = await time(() => compareRuns(db, base, cand));
    samples.push(ms);
    rows = out.length;
  }
  log(
    `${label}: median ${median(samples).toFixed(2)} ms per compare (${rows} scenarios, ${samples.length} samples, round trip from Node)`,
  );
}

const fixtureBodies = () =>
  (["bike-shop-v1", "bike-shop-v2", "bike-shop-v3"] as const).map((f) => fixtureText(f));
const bigBase = JSON.stringify(enlarge("bike-shop-v1", "synthbase001"));
const bigCand = JSON.stringify(enlarge("bike-shop-v2", "synthcand001"));
log(
  `node ${process.version}, postgres ${((await db.execute(sql`show server_version`)) as unknown as { server_version: string }[])[0]?.server_version}`,
);
log(
  `synthetic runs: ${SCALE * 25} scenarios x ${5 * REPEAT} trials = ${SCALE * 25 * 5 * REPEAT} trials, ${(bigCand.length / 1e6).toFixed(1)} MB JSON each`,
);

await benchIngest("fixtures (125 trials, ~0.9 MB)", fixtureBodies);
await benchIngest("synthetic (5,000 trials)", () => [bigBase, bigCand]);

// Leave everything loaded for the compare measurements.
await db.execute(sql`truncate runs cascade`);
for (const body of [...fixtureBodies(), bigBase, bigCand]) await processUpload(db, body);
await db.execute(sql`analyze`);

await benchCompare("compare v1 -> v2 (25 scenarios)", "d8651e56f3ac", "d3657d88b22f");
await benchCompare("compare synthetic (250 scenarios)", "synthbase001", "synthcand001");

const plan = (await db.execute(
  sql`EXPLAIN (ANALYZE, BUFFERS, COSTS OFF) ${compareSql("synthbase001", "synthcand001")}`,
)) as unknown as { "QUERY PLAN": string }[];
const planText = plan.map((r) => r["QUERY PLAN"]).join("\n");
writeFileSync("docs/explain-compare-synthetic.txt", `${planText}\n`);
log("EXPLAIN (ANALYZE, BUFFERS) written to docs/explain-compare-synthetic.txt");
for (const l of planText.split("\n").filter((l) => /Execution Time|Planning Time/.test(l)))
  log(l.trim());

writeFileSync("docs/bench-results.txt", `${lines.join("\n")}\n`);
await client.end();
