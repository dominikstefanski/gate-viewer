import { describe, expect, it } from "vitest";
import { classifyRuns } from "@/lib/compare/classify";
import { compareRuns } from "@/lib/db/queries/compare";
import { getTrial } from "@/lib/db/queries/runs";
import { parseJsonLossless } from "@/lib/ingest/lossless-json";
import { processUpload } from "@/lib/ingest/process-upload";
import { resultsSchema } from "@/lib/ingest/results-schema";
import { firstDifference } from "@/lib/transcript/first-difference";
import { type FixtureName, fixtureText } from "../support/fixtures";
import { connectTestDb } from "./helpers";

const { db } = connectTestDb();

const RUN_IDS: Record<FixtureName, string> = {
  "bike-shop-v1": "d8651e56f3ac",
  "bike-shop-v2": "d3657d88b22f",
  "bike-shop-v3": "377d56e34c2a",
};

function gates(name: FixtureName) {
  return resultsSchema
    .parse(parseJsonLossless(fixtureText(name)))
    .scenarios.map((s) => ({ id: s.id, gatePassed: s.summary.gate_passed }));
}

async function seedAll() {
  for (const name of Object.keys(RUN_IDS) as FixtureName[]) {
    const r = await processUpload(db, fixtureText(name));
    expect(r.kind).toBe("stored");
  }
}

// Every ordered pair of fixtures, including each run compared with itself (nothing can
// regress there, and the added/removed paths of the FULL JOIN must stay empty).
const NAMES = Object.keys(RUN_IDS) as FixtureName[];
const PAIRS: [FixtureName, FixtureName][] = NAMES.flatMap((base) =>
  NAMES.map((cand): [FixtureName, FixtureName] => [base, cand]),
);

describe("compareRuns (SQL)", () => {
  it.each(PAIRS)("classifies %s -> %s exactly like the TypeScript spec", async (base, cand) => {
    await seedAll();
    const fromSql = await compareRuns(db, RUN_IDS[base], RUN_IDS[cand]);
    const fromSpec = classifyRuns(gates(base), gates(cand));
    expect(fromSql.map((r) => ({ id: r.scenarioId, cls: r.cls }))).toEqual(fromSpec);
  });

  it("finds the seven v1 -> v2 regressions, each with a passing and a failing trial", async () => {
    await seedAll();
    const regressed = (
      await compareRuns(db, RUN_IDS["bike-shop-v1"], RUN_IDS["bike-shop-v2"])
    ).filter((r) => r.cls === "regressed");
    expect(regressed).toHaveLength(7);
    for (const r of regressed) {
      expect(r.baseTrial).not.toBeNull();
      expect(r.candTrial).not.toBeNull();
    }
    const brake = regressed.find((r) => r.scenarioId === "book-brake-happy");
    // v2 skips check_availability: call 0 (find_customer) matches, call 1 differs.
    expect(brake).toMatchObject({ basePasses: 5, candPasses: 0, firstDiffCall: 1 });
  });

  it("reports v3's early booking as a turn difference at the booking call", async () => {
    await seedAll();
    const rows = await compareRuns(db, RUN_IDS["bike-shop-v1"], RUN_IDS["bike-shop-v3"]);
    expect(rows.find((r) => r.scenarioId === "book-brake-happy")).toMatchObject({
      cls: "regressed",
      firstDiffCall: 2,
      diffBaseName: "book_appointment",
      diffCandName: "book_appointment",
      diffBaseTurn: 3,
      diffCandTurn: 2,
    });
  });

  it.each(PAIRS)(
    "first differing call in SQL matches firstDifference() for %s -> %s",
    async (base, cand) => {
      await seedAll();
      const regressed = (await compareRuns(db, RUN_IDS[base], RUN_IDS[cand])).filter(
        (r) => r.cls === "regressed",
      );
      for (const r of regressed) {
        const [b, c] = await Promise.all([
          getTrial(db, RUN_IDS[base], r.scenarioId, r.baseTrial as number),
          getTrial(db, RUN_IDS[cand], r.scenarioId, r.candTrial as number),
        ]);
        const diff = firstDifference(b?.toolCalls ?? [], c?.toolCalls ?? []);
        expect(r.firstDiffCall, r.scenarioId).toBe(diff?.index ?? null);
      }
    },
  );

  it("reports scenarios present on one side only as added or removed", async () => {
    await processUpload(db, fixtureText("bike-shop-v1"));
    const doc = JSON.parse(fixtureText("bike-shop-v2"));
    // A candidate that dropped one scenario and introduced a new one.
    const dropped = doc.scenarios[0].id;
    doc.run_id = "edited000001";
    doc.scenarios[0].id = "brand-new-scenario";
    for (const t of doc.trials) if (t.scenario_id === dropped) t.scenario_id = "brand-new-scenario";
    expect((await processUpload(db, JSON.stringify(doc))).kind).toBe("stored");

    const result = await compareRuns(db, RUN_IDS["bike-shop-v1"], "edited000001");
    expect(result.find((r) => r.scenarioId === "brand-new-scenario")?.cls).toBe("added");
    expect(result.find((r) => r.scenarioId === dropped)).toMatchObject({
      cls: "removed",
      candPasses: null,
    });
  });

  it("returns an empty comparison for unknown run ids", async () => {
    expect(await compareRuns(db, "nope", "also-nope")).toEqual([]);
  });
});
