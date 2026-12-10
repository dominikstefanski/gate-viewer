import { describe, expect, it } from "vitest";
import { alignByIndex, changedPaths, firstDifference } from "@/lib/transcript/first-difference";
import { jsonEqual } from "@/lib/transcript/json-equal";

const call = (name: string, args: Record<string, unknown> = {}, turn = 1) => ({ name, args, turn });

describe("firstDifference", () => {
  it("returns null for identical sequences, including key order differences", () => {
    expect(
      firstDifference(
        [call("find_customer", { name: "Dana", phone: "555" })],
        [call("find_customer", { phone: "555", name: "Dana" })],
      ),
    ).toBeNull();
    expect(firstDifference([], [])).toBeNull();
  });

  it("finds a skipped tool (the v2 booking regression)", () => {
    const base = [call("find_customer"), call("check_availability"), call("book_appointment")];
    const cand = [call("find_customer"), call("book_appointment")];
    expect(firstDifference(base, cand)).toEqual({ index: 1, kind: "name" });
  });

  it("reports changed argument paths when the tool is the same", () => {
    const base = [call("book_appointment", { slot: "2027-01-07T15:00", customer: { id: "C1" } })];
    const cand = [call("book_appointment", { slot: "2027-01-07T16:00", customer: { id: "C1" } })];
    expect(firstDifference(base, cand)).toEqual({ index: 0, kind: "args", paths: ["slot"] });
  });

  it("handles one sequence being a prefix of the other", () => {
    const a = [call("x"), call("y")];
    expect(firstDifference(a, a.slice(0, 1))).toEqual({ index: 1, kind: "only_in_base" });
    expect(firstDifference(a.slice(0, 1), a)).toEqual({ index: 1, kind: "only_in_candidate" });
    expect(firstDifference([], a)).toEqual({ index: 0, kind: "only_in_candidate" });
  });

  it("finds the same call made in an earlier turn (the v3 missing-confirmation regression)", () => {
    const base = [call("find_customer"), call("book_appointment", { slot: "x" }, 3)];
    const cand = [call("find_customer"), call("book_appointment", { slot: "x" }, 2)];
    expect(firstDifference(base, cand)).toEqual({
      index: 1,
      kind: "turn",
      baseTurn: 3,
      candidateTurn: 2,
    });
  });

  it("treats true and 1 as different, like jsonb", () => {
    expect(firstDifference([call("t", { n: 1 })], [call("t", { n: true })])?.kind).toBe("args");
  });
});

describe("changedPaths", () => {
  it("walks nested objects and reports added and removed keys", () => {
    expect(changedPaths({ a: { b: 1, c: 2 }, d: 1 }, { a: { b: 1, c: 3 }, e: 1 })).toEqual([
      "a.c",
      "d",
      "e",
    ]);
  });

  it("reports whole arrays rather than inventing element pairings", () => {
    expect(changedPaths({ xs: [1, 2] }, { xs: [2, 1] })).toEqual(["xs"]);
  });
});

describe("jsonEqual", () => {
  it.each([
    [{ a: [1, { b: null }] }, { a: [1, { b: null }] }, true],
    [{ a: 1 }, { a: 1, b: undefined }, false],
    [[1, 2], [2, 1], false],
    [null, {}, false],
    [[], {}, false],
    ["1", 1, false],
  ])("jsonEqual(%j, %j) = %s", (a, b, expected) => {
    expect(jsonEqual(a, b)).toBe(expected);
  });
});

describe("alignByIndex", () => {
  it("pads the shorter side", () => {
    expect(alignByIndex(["a", "b"], ["a"])).toEqual([
      { index: 0, base: "a", candidate: "a" },
      { index: 1, base: "b", candidate: undefined },
    ]);
  });
});
