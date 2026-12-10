import { jsonEqual } from "./json-equal";

export type CallLike = { name: string; args: Record<string, unknown>; turn: number };

export type FirstDifference =
  | { index: number; kind: "name" }
  | { index: number; kind: "args"; paths: string[] }
  | { index: number; kind: "turn"; baseTurn: number; candidateTurn: number }
  | { index: number; kind: "only_in_base" }
  | { index: number; kind: "only_in_candidate" };

/**
 * The first position where two trials' tool-call sequences part ways.
 *
 * Calls are compared by name, arguments and the user turn they were made in. The turn
 * matters: an agent that books in turn 2 instead of waiting for the confirmation in
 * turn 3 makes the same call at the wrong moment (agent-gate's v3 regression). Results
 * are deliberately ignored: they come from the toolset, and a different result at an
 * identical call is a consequence of earlier state, not a decision the agent made.
 * Returns null when the sequences are equal.
 */
export function firstDifference(
  base: readonly CallLike[],
  candidate: readonly CallLike[],
): FirstDifference | null {
  const shared = Math.min(base.length, candidate.length);
  for (let i = 0; i < shared; i++) {
    const b = base[i] as CallLike;
    const c = candidate[i] as CallLike;
    if (b.name !== c.name) return { index: i, kind: "name" };
    if (!jsonEqual(b.args, c.args))
      return { index: i, kind: "args", paths: changedPaths(b.args, c.args) };
    if (b.turn !== c.turn)
      return { index: i, kind: "turn", baseTurn: b.turn, candidateTurn: c.turn };
  }
  if (base.length > shared) return { index: shared, kind: "only_in_base" };
  if (candidate.length > shared) return { index: shared, kind: "only_in_candidate" };
  return null;
}

/** Dotted paths whose values differ between two argument objects, for highlighting. */
export function changedPaths(a: unknown, b: unknown, prefix = ""): string[] {
  const isObj = (v: unknown): v is Record<string, unknown> =>
    v !== null && typeof v === "object" && !Array.isArray(v);
  if (isObj(a) && isObj(b)) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
    return keys.flatMap((k) => {
      const path = prefix ? `${prefix}.${k}` : k;
      if (!Object.hasOwn(a, k) || !Object.hasOwn(b, k)) return [path];
      return changedPaths(a[k], b[k], path);
    });
  }
  return jsonEqual(a, b) ? [] : [prefix || "(root)"];
}

export type AlignedRow<T> = { index: number; base: T | undefined; candidate: T | undefined };

/**
 * Pairs calls by position. Position (not an edit-distance alignment) is the honest
 * registration here: the question is "what did the agent do at step k", and the first
 * difference is defined positionally. Rows after it are shown, but marked as following
 * a divergence, since their pairing no longer means much.
 */
export function alignByIndex<T>(base: readonly T[], candidate: readonly T[]): AlignedRow<T>[] {
  const n = Math.max(base.length, candidate.length);
  return Array.from({ length: n }, (_, index) => ({
    index,
    base: base[index],
    candidate: candidate[index],
  }));
}
