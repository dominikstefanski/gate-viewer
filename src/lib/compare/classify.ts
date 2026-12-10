/**
 * Scenario-level comparison classes. The compare page gets these from SQL
 * (src/lib/db/queries/compare.ts); this function is the specification the SQL CASE is
 * tested against, and the oracle the e2e test derives its expectations from.
 *
 * A scenario "passes" when it passed its run's own per-scenario gate (Wilson lower bound
 * at or above min_lower_bound). Using the gate rather than "all trials passed" keeps the
 * viewer's verdict identical to the one agent-gate made in CI.
 */

export const COMPARE_CLASSES = [
  "regressed",
  "fixed",
  "still_failing",
  "added",
  "removed",
  "still_passing",
] as const;
export type CompareClass = (typeof COMPARE_CLASSES)[number];

export const CLASS_LABEL: Record<CompareClass, string> = {
  regressed: "Regressed",
  fixed: "Fixed",
  still_failing: "Still failing",
  added: "Added",
  removed: "Removed",
  still_passing: "Still passing",
};

/** `null` means the scenario is absent from that run. */
export function classifyScenario(
  basePassed: boolean | null,
  candidatePassed: boolean | null,
): CompareClass {
  if (basePassed === null && candidatePassed === null) {
    throw new Error("a scenario must exist in at least one run");
  }
  if (basePassed === null) return "added";
  if (candidatePassed === null) return "removed";
  if (basePassed && !candidatePassed) return "regressed";
  if (!basePassed && candidatePassed) return "fixed";
  return basePassed ? "still_passing" : "still_failing";
}

export type ScenarioGate = { id: string; gatePassed: boolean };

export type ClassifiedScenario = { id: string; cls: CompareClass };

/** Classify every scenario id that appears in either run, in display order. */
export function classifyRuns(
  base: readonly ScenarioGate[],
  candidate: readonly ScenarioGate[],
): ClassifiedScenario[] {
  const b = new Map(base.map((s) => [s.id, s.gatePassed]));
  const c = new Map(candidate.map((s) => [s.id, s.gatePassed]));
  const ids = [...new Set([...b.keys(), ...c.keys()])];
  return (
    ids
      .map((id) => ({ id, cls: classifyScenario(b.get(id) ?? null, c.get(id) ?? null) }))
      // Byte-order tiebreak, matching the SQL's ORDER BY ... COLLATE "C".
      .sort(
        (x, y) =>
          COMPARE_CLASSES.indexOf(x.cls) - COMPARE_CLASSES.indexOf(y.cls) ||
          (x.id < y.id ? -1 : x.id > y.id ? 1 : 0),
      )
  );
}
