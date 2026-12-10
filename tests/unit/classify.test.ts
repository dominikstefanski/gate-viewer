import { describe, expect, it } from "vitest";
import { classifyRuns, classifyScenario } from "@/lib/compare/classify";
import { parseJsonLossless } from "@/lib/ingest/lossless-json";
import { resultsSchema } from "@/lib/ingest/results-schema";
import { fixtureText } from "../support/fixtures";

describe("classifyScenario", () => {
  it.each([
    [true, false, "regressed"],
    [false, true, "fixed"],
    [false, false, "still_failing"],
    [true, true, "still_passing"],
    [null, true, "added"],
    [null, false, "added"],
    [true, null, "removed"],
    [false, null, "removed"],
  ] as const)("base=%s candidate=%s -> %s", (base, cand, expected) => {
    expect(classifyScenario(base, cand)).toBe(expected);
  });

  it("refuses a scenario present in neither run", () => {
    expect(() => classifyScenario(null, null)).toThrow();
  });
});

describe("classifyRuns", () => {
  it("lists regressions first and breaks ties by byte order", () => {
    const result = classifyRuns(
      [
        { id: "b", gatePassed: true },
        { id: "a", gatePassed: true },
        { id: "gone", gatePassed: true },
        { id: "C", gatePassed: false },
      ],
      [
        { id: "a", gatePassed: false },
        { id: "b", gatePassed: false },
        { id: "C", gatePassed: true },
        { id: "new", gatePassed: false },
      ],
    );
    expect(result).toEqual([
      { id: "a", cls: "regressed" },
      { id: "b", cls: "regressed" },
      { id: "C", cls: "fixed" },
      { id: "new", cls: "added" },
      { id: "gone", cls: "removed" },
    ]);
  });

  it("finds the seven v2 regressions agent-gate's README reports against v1", () => {
    const load = (name: "bike-shop-v1" | "bike-shop-v2") =>
      resultsSchema
        .parse(parseJsonLossless(fixtureText(name)))
        .scenarios.map((s) => ({ id: s.id, gatePassed: s.summary.gate_passed }));
    const result = classifyRuns(load("bike-shop-v1"), load("bike-shop-v2"));
    const regressed = result.filter((r) => r.cls === "regressed");
    expect(regressed).toHaveLength(7);
    expect(regressed.map((r) => r.id)).toContain("book-brake-happy");
    expect(result.filter((r) => r.cls === "still_passing")).toHaveLength(18);
  });
});
