import { describe, expect, it } from "vitest";
import { parseJsonLossless } from "@/lib/ingest/lossless-json";
import { type RunResults, resultsSchema } from "@/lib/ingest/results-schema";
import { normalQuantile, wilsonInterval } from "@/lib/stats/wilson";
import { FIXTURE_NAMES, fixtureText } from "../support/fixtures";

describe("normalQuantile", () => {
  it("matches known quantiles", () => {
    expect(normalQuantile(0.975)).toBeCloseTo(1.959963984540054, 14);
    expect(normalQuantile(0.5)).toBe(0);
    expect(normalQuantile(0.025)).toBeCloseTo(-1.959963984540054, 14);
    // Deep tail goes through the third rational approximation.
    expect(normalQuantile(1e-10)).toBeCloseTo(-6.361340902404056, 10);
  });

  it("rejects probabilities outside (0, 1)", () => {
    expect(() => normalQuantile(0)).toThrow(RangeError);
    expect(() => normalQuantile(1)).toThrow(RangeError);
  });
});

describe("wilsonInterval", () => {
  it("gives the textbook value for 90/125 at 95%", () => {
    const { low, high } = wilsonInterval(90, 125, 0.95);
    expect(low).toBeCloseTo(0.6356, 4);
    expect(high).toBeCloseTo(0.7912, 4);
  });

  it("does not collapse to zero width at 0/n and n/n, unlike the Wald interval", () => {
    expect(wilsonInterval(5, 5)).toEqual({ low: expect.closeTo(0.5655, 4), high: 1 });
    expect(wilsonInterval(0, 5)).toEqual({ low: 0, high: expect.closeTo(0.4345, 4) });
  });

  it("returns the whole unit interval when there are no trials", () => {
    expect(wilsonInterval(0, 0)).toEqual({ low: 0, high: 1 });
  });

  it("narrows as trials grow at a fixed rate", () => {
    const small = wilsonInterval(8, 10);
    const large = wilsonInterval(800, 1000);
    expect(large.high - large.low).toBeLessThan(small.high - small.low);
  });

  it("rejects impossible counts", () => {
    expect(() => wilsonInterval(6, 5)).toThrow(RangeError);
    expect(() => wilsonInterval(-1, 5)).toThrow(RangeError);
    expect(() => wilsonInterval(1.5, 5)).toThrow(RangeError);
    expect(() => wilsonInterval(1, 5, 1)).toThrow(RangeError);
  });

  // agent-gate computes the same interval in Python; every number it wrote must be
  // reproducible here, or the viewer would contradict the gate decision it displays.
  it.each(FIXTURE_NAMES)("reproduces every interval agent-gate wrote in %s", (name) => {
    const run: RunResults = resultsSchema.parse(parseJsonLossless(fixtureText(name)));
    const confidence = run.config.gate.confidence;
    const rates = [run.gate.suite, ...run.scenarios.map((s) => s.summary)];
    for (const r of rates) {
      const { low, high } = wilsonInterval(r.passes, r.trials, confidence);
      expect(Math.abs(low - r.ci_low)).toBeLessThan(1e-12);
      expect(Math.abs(high - r.ci_high)).toBeLessThan(1e-12);
    }
  });
});
