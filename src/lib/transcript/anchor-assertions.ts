import { type DiffRow, diffValues, type MatchMode, valuesMatch } from "./value-diff";

/**
 * Decides where in a transcript a failed assertion should be shown.
 *
 * agent-gate's assertion records do not say which tool call they concern: `actual` is
 * null for a tool_called check, a list of call names when the tool was never called, the
 * offending args for tool_not_called, and the call sequence for tool_order. The call is
 * only mentioned inside the human-readable `message`. Parsing that text would be brittle,
 * so the anchor is re-derived from `expected` and the trial's tool calls instead.
 */

export type AnchorCall = {
  index: number;
  turn: number;
  name: string;
  args: Record<string, unknown>;
};

export type AssertionInput = {
  kind: string;
  passed: boolean;
  expected: unknown;
  actual: unknown;
};

export type Anchor =
  | { at: "call"; callIndex: number }
  | { at: "turn"; turn: number }
  | { at: "end" };

export type AnchoredAssertion = { anchor: Anchor; diff: DiffRow[] };

type ToolExpectation = {
  name?: unknown;
  args?: unknown;
  match?: unknown;
  turn?: unknown;
  times?: unknown;
};

function asObject(v: unknown): ToolExpectation {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as ToolExpectation) : {};
}

function mismatchCount(rows: DiffRow[]): number {
  return rows.filter((r) => r.status !== "match").length;
}

function anchorToolCalled(
  expected: ToolExpectation,
  calls: readonly AnchorCall[],
): AnchoredAssertion {
  const name = typeof expected.name === "string" ? expected.name : undefined;
  const turn = typeof expected.turn === "number" ? expected.turn : undefined;
  const mode: MatchMode = expected.match === "exact" ? "exact" : "subset";
  const sameName = calls.filter((c) => c.name === name);
  if (sameName.length === 0) {
    return { anchor: turn !== undefined ? { at: "turn", turn } : { at: "end" }, diff: [] };
  }

  const argRows = (c: AnchorCall) =>
    expected.args && typeof expected.args === "object"
      ? diffValues(expected.args, c.args, mode).map((r) => ({ ...r, path: `args.${r.path}` }))
      : [];
  const turnRows = (c: AnchorCall): DiffRow[] =>
    turn === undefined
      ? []
      : [
          {
            path: "turn",
            status: c.turn === turn ? "match" : "mismatch",
            expected: turn,
            actual: c.turn,
          },
        ];

  // The closest call: fewest mismatching argument paths, then nearest to the expected turn.
  let best = sameName[0] as AnchorCall;
  let bestMismatches = Number.POSITIVE_INFINITY;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const c of sameName) {
    const mismatches = mismatchCount(argRows(c));
    const distance = turn === undefined ? 0 : Math.abs(c.turn - turn);
    if (mismatches < bestMismatches || (mismatches === bestMismatches && distance < bestDistance)) {
      best = c;
      bestMismatches = mismatches;
      bestDistance = distance;
    }
  }

  const rows = [...argRows(best), ...turnRows(best)];
  if (typeof expected.times === "number") {
    const matching = sameName.filter(
      (c) =>
        (!expected.args || valuesMatch(expected.args, c.args, mode)) &&
        (turn === undefined || c.turn === turn),
    ).length;
    rows.push({
      path: "times",
      status: matching === expected.times ? "match" : "mismatch",
      expected: expected.times,
      actual: matching,
    });
  }
  return { anchor: { at: "call", callIndex: best.index }, diff: rows };
}

function anchorToolNotCalled(
  expected: ToolExpectation,
  calls: readonly AnchorCall[],
): AnchoredAssertion {
  const offending = calls.find(
    (c) =>
      c.name === expected.name &&
      (expected.args == null || valuesMatch(expected.args, c.args, "subset")),
  );
  return {
    anchor: offending ? { at: "call", callIndex: offending.index } : { at: "end" },
    diff: [],
  };
}

function anchorToolOrder(expected: unknown, calls: readonly AnchorCall[]): AnchoredAssertion {
  const order = Array.isArray(expected) ? expected : [];
  // Same greedy subsequence search agent-gate describes ("searched after call #k"). The
  // assertion is anchored after the last call that fit before the first gap. The diff row
  // for each expected name says what really happened: in order, called but out of order
  // (an earlier position), or never called. A gap does not make later calls "missing".
  let pos = 0;
  let anchorCall: AnchorCall | undefined;
  let gapSeen = false;
  const diff: DiffRow[] = [];
  order.forEach((name, i) => {
    const path = `order[${i + 1}]`;
    const found = calls.findIndex((c, j) => j >= pos && c.name === name);
    if (found !== -1) {
      const call = calls[found] as AnchorCall;
      if (!gapSeen) anchorCall = call;
      pos = found + 1;
      diff.push({
        path,
        status: "match",
        expected: name,
        actual: `${name}, call #${call.index + 1}`,
      });
      return;
    }
    gapSeen = true;
    const anywhere = calls.find((c) => c.name === name);
    diff.push(
      anywhere
        ? {
            path,
            status: "mismatch",
            expected: name,
            actual: `${name}, call #${anywhere.index + 1} (out of order)`,
          }
        : { path, status: "missing", expected: name, actual: undefined },
    );
  });
  return {
    anchor: anchorCall ? { at: "call", callIndex: anchorCall.index } : { at: "turn", turn: 1 },
    diff,
  };
}

export function anchorAssertion(
  a: AssertionInput,
  calls: readonly AnchorCall[],
): AnchoredAssertion {
  switch (a.kind) {
    case "tool_called":
      return anchorToolCalled(asObject(a.expected), calls);
    case "tool_not_called":
      return anchorToolNotCalled(asObject(a.expected), calls);
    case "tool_order":
      return anchorToolOrder(a.expected, calls);
    case "final_state": {
      const comparable = a.expected !== null && a.actual !== null && typeof a.expected === "object";
      return {
        anchor: { at: "end" },
        diff: comparable ? diffValues(a.expected, a.actual, "subset") : [],
      };
    }
    default:
      return { anchor: { at: "end" }, diff: [] };
  }
}
