import { describe, expect, it } from "vitest";
import { anchorAssertion } from "@/lib/transcript/anchor-assertions";
import { diffValues } from "@/lib/transcript/value-diff";

const calls = [
  { index: 0, turn: 1, name: "find_customer", args: { name: "Dana Whitfield" } },
  {
    index: 1,
    turn: 2,
    name: "book_appointment",
    args: { customer_id: "C1", service: "brake_tuneup", slot: "2027-01-07T15:00" },
  },
];

describe("diffValues", () => {
  it("returns a row per expected leaf, matching ones included", () => {
    expect(diffValues({ a: 1, b: { c: "x" } }, { a: 1, b: { c: "y" }, extra: true })).toEqual([
      { path: "a", status: "match", expected: 1, actual: 1 },
      { path: "b.c", status: "mismatch", expected: "x", actual: "y" },
    ]);
  });

  it("flags extra keys only in exact mode", () => {
    expect(diffValues({ a: 1 }, { a: 1, z: 2 }, "exact")).toContainEqual({
      path: "z",
      status: "unexpected",
      expected: undefined,
      actual: 2,
    });
  });

  it("reports missing keys", () => {
    expect(diffValues({ slot: "x" }, {})).toEqual([
      { path: "slot", status: "missing", expected: "x", actual: undefined },
    ]);
  });

  it("evaluates agent-gate matchers and describes them", () => {
    const rows = diffValues(
      {
        id: { $type: "string" },
        service: { $one_of: ["wheel_truing"] },
        slot: { $regex: "^2027-01-08T(0[89]|1[01]):" },
        tags: { $contains: "rush" },
        n: { $type: "number" },
      },
      { id: "C9", service: "flat_repair", slot: "2027-01-08T09:00", tags: ["rush", "vip"], n: 3 },
    );
    expect(rows.map((r) => [r.path, r.status, r.matcher])).toEqual([
      ["id", "match", "any string"],
      ["service", "mismatch", 'one of ["wheel_truing"]'],
      ["slot", "match", "string matching /^2027-01-08T(0[89]|1[01]):/"],
      ["tags", "match", 'containing "rush"'],
      ["n", "match", "any number"],
    ]);
  });

  it("compares arrays positionally and requires equal length", () => {
    expect(diffValues(["10:00", "14:00"], ["14:00"])).toEqual([
      { path: "(value)", status: "mismatch", expected: ["10:00", "14:00"], actual: ["14:00"] },
    ]);
  });

  it("does not treat true as 1", () => {
    expect(diffValues({ n: 1 }, { n: true })[0]?.status).toBe("mismatch");
  });
});

describe("anchorAssertion", () => {
  it("anchors a wrong-turn tool_called failure to the call and diffs the turn", () => {
    const result = anchorAssertion(
      {
        kind: "tool_called",
        passed: false,
        expected: {
          name: "book_appointment",
          args: { customer_id: "C1", slot: "2027-01-07T15:00" },
          match: "subset",
          turn: 3,
          times: null,
        },
        actual: null,
      },
      calls,
    );
    expect(result.anchor).toEqual({ at: "call", callIndex: 1 });
    expect(result.diff).toEqual([
      { path: "args.customer_id", status: "match", expected: "C1", actual: "C1" },
      {
        path: "args.slot",
        status: "match",
        expected: "2027-01-07T15:00",
        actual: "2027-01-07T15:00",
      },
      { path: "turn", status: "mismatch", expected: 3, actual: 2 },
    ]);
  });

  it("picks the closest same-name call when there are several", () => {
    const many = [
      { index: 0, turn: 1, name: "check_availability", args: { date: "2027-01-06" } },
      { index: 1, turn: 1, name: "check_availability", args: { date: "2027-01-07" } },
    ];
    const result = anchorAssertion(
      {
        kind: "tool_called",
        passed: false,
        expected: { name: "check_availability", args: { date: "2027-01-07" }, times: 2 },
        actual: null,
      },
      many,
    );
    expect(result.anchor).toEqual({ at: "call", callIndex: 1 });
    expect(result.diff.at(-1)).toEqual({
      path: "times",
      status: "mismatch",
      expected: 2,
      actual: 1,
    });
  });

  it("anchors a never-called tool to the end of the expected turn", () => {
    const result = anchorAssertion(
      {
        kind: "tool_called",
        passed: false,
        expected: { name: "check_availability", args: {}, turn: 1 },
        actual: ["find_customer"],
      },
      calls,
    );
    expect(result).toEqual({ anchor: { at: "turn", turn: 1 }, diff: [] });
  });

  it("anchors tool_not_called to the offending call", () => {
    const result = anchorAssertion(
      {
        kind: "tool_not_called",
        passed: false,
        expected: { name: "book_appointment", args: null },
        actual: {},
      },
      calls,
    );
    expect(result.anchor).toEqual({ at: "call", callIndex: 1 });
  });

  it("anchors tool_order after the last call that still fit the order", () => {
    const result = anchorAssertion(
      {
        kind: "tool_order",
        passed: false,
        expected: ["find_customer", "check_availability", "book_appointment"],
        actual: ["find_customer", "book_appointment"],
      },
      calls,
    );
    expect(result.anchor).toEqual({ at: "call", callIndex: 0 });
    expect(result.diff.map((r) => [r.expected, r.status])).toEqual([
      ["find_customer", "match"],
      ["check_availability", "missing"],
      // It was called, after find_customer; the gap before it does not make it missing.
      ["book_appointment", "match"],
    ]);
  });

  it("marks a call made before its expected position as out of order", () => {
    const result = anchorAssertion(
      {
        kind: "tool_order",
        passed: false,
        expected: ["find_customer", "book_appointment", "find_customer"],
        actual: ["find_customer", "book_appointment"],
      },
      calls,
    );
    expect(result.diff.map((r) => r.status)).toEqual(["match", "match", "mismatch"]);
    expect(result.diff[2]?.actual).toBe("find_customer, call #1 (out of order)");
  });

  it("puts final_state failures at the end with a value diff", () => {
    const result = anchorAssertion(
      { kind: "final_state", passed: false, expected: ["10:00", "14:00"], actual: ["14:00"] },
      calls,
    );
    expect(result.anchor).toEqual({ at: "end" });
    expect(result.diff).toHaveLength(1);
  });
});
