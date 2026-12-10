import type { ScenarioRow } from "@/lib/db/queries/runs";
import { type Interval, wilsonInterval } from "@/lib/stats/wilson";

/**
 * Run-detail table state. All of it lives in the URL (?show=&q=&sort=&dir=), so a
 * filtered, sorted view can be pasted into a PR comment, and the page works as plain
 * links and a GET form with no client-side JavaScript.
 */

export const SHOW_VALUES = ["all", "failing", "disputed"] as const;
export const SORT_VALUES = ["failures", "id", "rate", "low", "disputed"] as const;
export type Show = (typeof SHOW_VALUES)[number];
export type Sort = (typeof SORT_VALUES)[number];
export type Dir = "asc" | "desc";

export type TableState = { show: Show; q: string; sort: Sort; dir: Dir };

export const DEFAULT_STATE: TableState = { show: "all", q: "", sort: "failures", dir: "asc" };

type Params = Record<string, string | string[] | undefined>;

function pick<T extends string>(
  value: string | string[] | undefined,
  allowed: readonly T[],
  fallback: T,
): T {
  const v = Array.isArray(value) ? value[0] : value;
  return (allowed as readonly string[]).includes(v ?? "") ? (v as T) : fallback;
}

/** Unknown or malformed values fall back to defaults instead of erroring. */
export function parseTableState(params: Params): TableState {
  const q = params.q;
  return {
    show: pick(params.show, SHOW_VALUES, DEFAULT_STATE.show),
    q: (Array.isArray(q) ? q[0] : q)?.trim().slice(0, 200) ?? "",
    sort: pick(params.sort, SORT_VALUES, DEFAULT_STATE.sort),
    dir: pick(params.dir, ["asc", "desc"] as const, DEFAULT_STATE.dir),
  };
}

/** Query string for a state, omitting defaults so URLs stay short. */
export function tableHref(base: string, state: TableState): string {
  const p = new URLSearchParams();
  if (state.show !== DEFAULT_STATE.show) p.set("show", state.show);
  if (state.q) p.set("q", state.q);
  if (state.sort !== DEFAULT_STATE.sort) p.set("sort", state.sort);
  if (state.dir !== DEFAULT_STATE.dir) p.set("dir", state.dir);
  const qs = p.toString();
  return qs ? `${base}?${qs}` : base;
}

export type ScenarioView = ScenarioRow & { rate: number; interval: Interval };

const byId = (a: ScenarioView, b: ScenarioView) =>
  a.scenarioId < b.scenarioId ? -1 : a.scenarioId > b.scenarioId ? 1 : 0;

const comparators: Record<Sort, (a: ScenarioView, b: ScenarioView) => number> = {
  // Default: gate failures first, worst lower bound first within them, then file order.
  failures: (a, b) =>
    Number(a.gatePassed) - Number(b.gatePassed) ||
    a.interval.low - b.interval.low ||
    a.position - b.position,
  id: byId,
  rate: (a, b) => a.rate - b.rate || byId(a, b),
  low: (a, b) => a.interval.low - b.interval.low || byId(a, b),
  disputed: (a, b) => a.disputed - b.disputed || byId(a, b),
};

export function buildScenarioView(
  rows: readonly ScenarioRow[],
  confidence: number,
  state: TableState,
): ScenarioView[] {
  const needle = state.q.toLowerCase();
  const views = rows
    .map((r) => ({
      ...r,
      rate: r.trials ? r.passes / r.trials : 0,
      interval: wilsonInterval(r.passes, r.trials, confidence),
    }))
    .filter((r) =>
      state.show === "failing" ? !r.gatePassed : state.show === "disputed" ? r.disputed > 0 : true,
    )
    .filter(
      (r) =>
        !needle ||
        r.scenarioId.toLowerCase().includes(needle) ||
        r.description.toLowerCase().includes(needle),
    );
  const cmp = comparators[state.sort];
  views.sort(state.dir === "asc" ? cmp : (a, b) => cmp(b, a));
  return views;
}
