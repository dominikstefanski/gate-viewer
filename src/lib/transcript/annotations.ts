import type { TrialDetail } from "@/lib/db/queries/runs";
import { anchorAssertion } from "./anchor-assertions";
import type { DiffRow } from "./value-diff";

export type Annotation = {
  position: number;
  kind: string;
  message: string;
  diff: DiffRow[];
  /** agent-gate's own per-path difference strings, shown when we have no structured diff. */
  reportedDiff: string[];
};

export type AnnotationIndex = {
  byCall: Map<number, Annotation[]>;
  byTurn: Map<number, Annotation[]>;
  atEnd: Annotation[];
};

function push<K>(map: Map<K, Annotation[]>, key: K, a: Annotation) {
  const list = map.get(key);
  if (list) list.push(a);
  else map.set(key, [a]);
}

/** Groups a trial's failed assertions by where the transcript should show them. */
export function indexFailedAssertions(
  detail: Pick<TrialDetail, "assertions" | "toolCalls">,
): AnnotationIndex {
  const calls = detail.toolCalls.map((c) => ({
    index: c.callIndex,
    turn: c.turn,
    name: c.name,
    args: c.args,
  }));
  const index: AnnotationIndex = { byCall: new Map(), byTurn: new Map(), atEnd: [] };
  for (const a of detail.assertions) {
    if (a.passed) continue;
    const { anchor, diff } = anchorAssertion(a, calls);
    const annotation = {
      position: a.position,
      kind: a.kind,
      message: a.message,
      diff,
      reportedDiff: a.diff,
    };
    if (anchor.at === "call") push(index.byCall, anchor.callIndex, annotation);
    else if (anchor.at === "turn") push(index.byTurn, anchor.turn, annotation);
    else index.atEnd.push(annotation);
  }
  return index;
}
