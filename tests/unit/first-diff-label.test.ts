import { describe, expect, it } from "vitest";
import { firstDiffLabel } from "@/lib/compare/first-diff-label";

const pair = {
  baseTrial: 0,
  candTrial: 1,
  firstDiffCall: 2,
  diffBaseName: "book_appointment",
  diffCandName: "book_appointment",
  diffBaseTurn: 3,
  diffCandTurn: 3,
};

describe("firstDiffLabel", () => {
  it("says which side has no trial instead of claiming the calls match", () => {
    expect(firstDiffLabel({ ...pair, baseTrial: null, firstDiffCall: null })).toBe(
      "no passing base trial",
    );
    expect(firstDiffLabel({ ...pair, candTrial: null, firstDiffCall: null })).toBe(
      "no failing candidate trial",
    );
  });

  it("reports identical call sequences", () => {
    expect(firstDiffLabel({ ...pair, firstDiffCall: null })).toBe("same tool calls");
  });

  it("names both tools, or nothing for the side that stopped calling", () => {
    expect(firstDiffLabel({ ...pair, diffCandName: "cancel_appointment" })).toBe(
      "call #3: book_appointment → cancel_appointment",
    );
    expect(firstDiffLabel({ ...pair, diffCandName: null, diffCandTurn: null })).toBe(
      "call #3: book_appointment → nothing",
    );
  });

  it("describes a turn difference and an argument difference", () => {
    expect(firstDiffLabel({ ...pair, diffCandTurn: 2 })).toBe(
      "call #3: book_appointment in turn 2, base in turn 3",
    );
    expect(firstDiffLabel(pair)).toBe("call #3: book_appointment with different arguments");
  });
});
