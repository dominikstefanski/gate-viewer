import { describe, expect, it } from "vitest";
import { compareRuns } from "@/lib/db/queries/compare";
import { getRun, getTrial, listRuns, listScenarios, pickTrial } from "@/lib/db/queries/runs";
import { processUpload } from "@/lib/ingest/process-upload";
import { FIXTURE_NAMES, fixtureText } from "../support/fixtures";
import { connectTestDb } from "./helpers";

const { db } = connectTestDb();

async function seedAll() {
  for (const name of FIXTURE_NAMES) await processUpload(db, fixtureText(name));
}

describe("run list and scenario queries", () => {
  it("lists runs newest first with per-run counts that match agent-gate's report", async () => {
    await seedAll();
    const runs = await listRuns(db);
    // Same started_at to the second; ingestion order breaks the tie.
    expect(runs.map((r) => r.agentLabel)).toEqual([
      "bike-shop-reference-v3",
      "bike-shop-reference-v2",
      "bike-shop-reference-v1",
    ]);
    expect(runs.map((r) => [r.suitePasses, r.failedScenarios, r.disputedTrials])).toEqual([
      [35, 18, 90],
      [90, 7, 35],
      [125, 0, 0],
    ]);
  });

  it("returns per-scenario trial statuses and disagreement counts scoped to that scenario", async () => {
    await seedAll();
    const rows = await listScenarios(db, "d3657d88b22f");
    expect(rows).toHaveLength(25);
    const brake = rows.find((r) => r.scenarioId === "book-brake-happy");
    expect(brake).toMatchObject({
      passes: 0,
      firstFailingTrial: 0,
      trialStatuses: ["disputed", "disputed", "disputed", "disputed", "disputed"],
      codeFailJudgePass: 5,
      codePassJudgeFail: 0,
    });
    const passing = rows.find((r) => r.scenarioId === "availability-only");
    expect(passing).toMatchObject({ firstFailingTrial: null, codeFailJudgePass: 0 });
    expect(passing?.trialStatuses).toEqual(["pass", "pass", "pass", "pass", "pass"]);
  });

  it("loads a trial with its calls, assertions, verdict and siblings", async () => {
    await seedAll();
    const t = await getTrial(db, "d3657d88b22f", "book-brake-happy", 0);
    expect(t?.toolCalls.map((c) => c.name)).toEqual(["find_customer", "book_appointment"]);
    expect(t?.assertions.filter((a) => !a.passed).map((a) => a.kind)).toEqual(["tool_order"]);
    expect(t?.verdict).toMatchObject({ passed: true, citedTurn: 9 });
    expect(t?.siblings).toHaveLength(5);
    expect(await getTrial(db, "d3657d88b22f", "book-brake-happy", 99)).toBeNull();
  });

  it("picks a passing or failing trial and falls back when there is none", async () => {
    await seedAll();
    expect(await pickTrial(db, "d3657d88b22f", "book-brake-happy", false)).toBe(0);
    // No trial passes in v2, so asking for a pass falls back to trial 0.
    expect(await pickTrial(db, "d3657d88b22f", "book-brake-happy", true)).toBe(0);
    expect(await pickTrial(db, "d3657d88b22f", "nope", true)).toBeNull();
  });

  it("treats ids with a NUL (from %00 in a URL) as unknown instead of throwing", async () => {
    await seedAll();
    const nul = "d8651e56f3ac\u0000";
    expect(await getRun(db, nul)).toBeNull();
    expect(await listScenarios(db, nul)).toEqual([]);
    expect(await getTrial(db, "d8651e56f3ac", "\u0000", 0)).toBeNull();
    expect(await pickTrial(db, nul, "book-brake-happy", true)).toBeNull();
    expect(await compareRuns(db, nul, "d3657d88b22f")).toEqual([]);
  });
});
