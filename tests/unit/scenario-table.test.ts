import { describe, expect, it } from "vitest";
import type { ScenarioRow } from "@/lib/db/queries/runs";
import { buildScenarioView, DEFAULT_STATE, parseTableState, tableHref } from "@/lib/scenario-table";

const row = (
  scenarioId: string,
  passes: number,
  extra: Partial<ScenarioRow> = {},
): ScenarioRow => ({
  scenarioId,
  position: 0,
  description: `${scenarioId} description`,
  tags: [],
  trials: 5,
  passes,
  disputed: 0,
  judgeErrors: 0,
  gatePassed: passes === 5,
  firstFailingTrial: passes === 5 ? null : 0,
  trialStatuses: [],
  codeFailJudgePass: 0,
  codePassJudgeFail: 0,
  ...extra,
});

const rows = [
  row("book-a", 5, { position: 0 }),
  row("book-b", 0, { position: 1, disputed: 5 }),
  row("cancel", 3, { position: 2, disputed: 2 }),
  row("quote", 5, { position: 3 }),
];

describe("parseTableState", () => {
  it("falls back to defaults for missing or unknown values", () => {
    expect(parseTableState({})).toEqual(DEFAULT_STATE);
    expect(parseTableState({ show: "everything", sort: "drop table", dir: "up" })).toEqual(
      DEFAULT_STATE,
    );
  });

  it("takes the first value of a repeated parameter and trims the search", () => {
    expect(parseTableState({ show: ["failing", "all"], q: "  book " })).toMatchObject({
      show: "failing",
      q: "book",
    });
  });
});

describe("tableHref", () => {
  it("omits defaults and round-trips through parseTableState", () => {
    expect(tableHref("/runs/x", DEFAULT_STATE)).toBe("/runs/x");
    const state = { show: "disputed", q: "book a", sort: "rate", dir: "desc" } as const;
    const href = tableHref("/runs/x", state);
    expect(href).toBe("/runs/x?show=disputed&q=book+a&sort=rate&dir=desc");
    expect(parseTableState(Object.fromEntries(new URL(href, "http://h").searchParams))).toEqual(
      state,
    );
  });
});

describe("buildScenarioView", () => {
  it("puts gate failures first, worst lower bound first", () => {
    expect(buildScenarioView(rows, 0.95, DEFAULT_STATE).map((r) => r.scenarioId)).toEqual([
      "book-b",
      "cancel",
      "book-a",
      "quote",
    ]);
  });

  it("filters to failing or disputed scenarios and by text", () => {
    const ids = (state: Partial<typeof DEFAULT_STATE>) =>
      buildScenarioView(rows, 0.95, { ...DEFAULT_STATE, ...state }).map((r) => r.scenarioId);
    expect(ids({ show: "failing" })).toEqual(["book-b", "cancel"]);
    expect(ids({ show: "disputed", sort: "disputed", dir: "desc" })).toEqual(["book-b", "cancel"]);
    expect(ids({ q: "BOOK" })).toEqual(["book-b", "book-a"]);
  });

  it("sorts by rate in either direction with id as the tiebreak", () => {
    const view = buildScenarioView(rows, 0.95, { ...DEFAULT_STATE, sort: "rate", dir: "desc" });
    expect(view.map((r) => r.scenarioId)).toEqual(["quote", "book-a", "cancel", "book-b"]);
    expect(view[0]?.interval.low).toBeCloseTo(0.5655, 4);
  });
});
