import { describe, expect, it } from "vitest";
import { parseTrialIndex } from "@/lib/format";

describe("parseTrialIndex", () => {
  it("accepts plain non-negative integers and the first of repeated values", () => {
    expect(parseTrialIndex("0")).toBe(0);
    expect(parseTrialIndex("42")).toBe(42);
    expect(parseTrialIndex(["3", "9"])).toBe(3);
  });

  it("rejects anything Number() would accept but a URL should not", () => {
    for (const v of [undefined, "", " 1", "-1", "1.0", "1e3", "0x10", "Infinity", "9999999999"]) {
      expect(parseTrialIndex(v), String(v)).toBeNull();
    }
  });
});
