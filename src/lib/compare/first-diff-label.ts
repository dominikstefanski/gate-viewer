import type { ComparedScenario } from "@/lib/db/queries/compare";
import { callLabel } from "@/lib/format";

type Row = Pick<
  ComparedScenario,
  | "baseTrial"
  | "candTrial"
  | "firstDiffCall"
  | "diffBaseName"
  | "diffCandName"
  | "diffBaseTurn"
  | "diffCandTurn"
>;

/**
 * Link text for a regressed scenario on the compare page. A regression can lack one side
 * of the pair: a base gate that passed with no passing trial (min_lower_bound 0), or a
 * candidate gate that failed although every trial passed (too few trials for the bound).
 */
export function firstDiffLabel(r: Row): string {
  if (r.baseTrial === null) return "no passing base trial";
  if (r.candTrial === null) return "no failing candidate trial";
  if (r.firstDiffCall === null) return "same tool calls";
  const call = callLabel(r.firstDiffCall);
  if (r.diffBaseName !== r.diffCandName) {
    return `${call}: ${r.diffBaseName ?? "nothing"} → ${r.diffCandName ?? "nothing"}`;
  }
  if (r.diffBaseTurn !== r.diffCandTurn) {
    return `${call}: ${r.diffCandName} in turn ${r.diffCandTurn}, base in turn ${r.diffBaseTurn}`;
  }
  return `${call}: ${r.diffCandName} with different arguments`;
}
