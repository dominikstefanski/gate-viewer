import { describe, expect, it } from "vitest";
import { parseJsonLossless } from "@/lib/ingest/lossless-json";
import { formatPath, type ValidationResult, validateResults } from "@/lib/ingest/results-schema";
import { FIXTURE_NAMES, fixtureText } from "../support/fixtures";

function loadFixture(name: (typeof FIXTURE_NAMES)[number] = "bike-shop-v2") {
  // biome-ignore lint/suspicious/noExplicitAny: tests mutate the raw document freely
  return parseJsonLossless(fixtureText(name)) as any;
}

function errorsOf(result: ValidationResult) {
  if (result.ok) throw new Error("expected validation to fail");
  return result.errors;
}

describe("validateResults on real agent-gate output", () => {
  it.each(FIXTURE_NAMES)("accepts %s without warnings", (name) => {
    const result = validateResults(loadFixture(name));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.warnings).toEqual([]);
      expect(result.run.trials).toHaveLength(125);
    }
  });

  it("keeps 64-bit seeds exact instead of rounding them through a double", () => {
    const raw = fixtureText("bike-shop-v2");
    const seedInFile = /"seed": (\d+)/.exec(raw)?.[1];
    expect(seedInFile).toBeDefined();
    const result = validateResults(parseJsonLossless(raw));
    if (!result.ok) throw new Error("fixture should validate");
    expect(result.run.trials[0]?.seed).toBe(seedInFile);
    // The naive path really does corrupt it, which is why lossless parsing exists.
    expect(String(JSON.parse(raw).trials[0].seed)).not.toBe(seedInFile);
  });
});

describe("validateResults rejects bad input with a path and a reason", () => {
  it("rejects an unsupported major version", () => {
    const doc = loadFixture();
    doc.schema_version = "2.0";
    expect(errorsOf(validateResults(doc))).toContainEqual({
      path: "schema_version",
      message: expect.stringContaining("unsupported schema_version"),
    });
  });

  it("names the missing field", () => {
    const doc = loadFixture();
    delete doc.trials[3].judge_verdict;
    const errors = errorsOf(validateResults(doc));
    expect(errors.map((e) => e.path)).toContain("trials[3].judge_verdict");
  });

  it("rejects an unknown trial status", () => {
    const doc = loadFixture();
    doc.trials[0].status = "flaky";
    expect(errorsOf(validateResults(doc))[0]?.path).toBe("trials[0].status");
  });

  it("rejects a trial that points at a scenario the file does not define", () => {
    const doc = loadFixture();
    doc.trials[7].scenario_id = "no-such-scenario";
    const errors = errorsOf(validateResults(doc));
    expect(errors).toContainEqual({
      path: "trials[7].scenario_id",
      message: 'trial refers to unknown scenario "no-such-scenario"',
    });
  });

  it("rejects duplicate (scenario, trial) pairs", () => {
    const doc = loadFixture();
    doc.trials[1].trial = doc.trials[0].trial;
    const errors = errorsOf(validateResults(doc));
    expect(errors.some((e) => e.message.startsWith("duplicate trial"))).toBe(true);
  });

  it("rejects duplicate scenario ids", () => {
    const doc = loadFixture();
    doc.scenarios[1].id = doc.scenarios[0].id;
    expect(errorsOf(validateResults(doc))).toContainEqual({
      path: "scenarios[1].id",
      message: `duplicate scenario id "${doc.scenarios[0].id}"`,
    });
  });

  it("rejects duplicate tool call indexes within a trial, naming the call", () => {
    const doc = loadFixture();
    const i = doc.trials.findIndex((t: { tool_calls: unknown[] }) => t.tool_calls.length >= 3);
    const t = doc.trials[i];
    t.tool_calls[2].index = t.tool_calls[1].index;
    expect(errorsOf(validateResults(doc))).toContainEqual({
      path: `trials[${i}].tool_calls[2].index`,
      message: `duplicate tool call index ${t.tool_calls[1].index} in trial ${t.trial} of scenario "${t.scenario_id}"`,
    });
  });

  it("rejects tool call indexes that skip or are out of array order", () => {
    const doc = loadFixture();
    const i = doc.trials.findIndex((t: { tool_calls: unknown[] }) => t.tool_calls.length >= 2);
    doc.trials[i].tool_calls[1].index = 5;
    expect(errorsOf(validateResults(doc))).toContainEqual({
      path: `trials[${i}].tool_calls[1].index`,
      message: "tool call 1 has index 5. Indexes must run 0, 1, 2 in array order",
    });
  });

  it("allows the same tool call index in different trials", () => {
    expect(validateResults(loadFixture()).ok).toBe(true);
  });

  it("rejects a trial whose scenario already has that trial index, even when one is later", () => {
    const doc = loadFixture();
    doc.trials[4].trial = doc.trials[0].trial;
    doc.trials[4].scenario_id = doc.trials[0].scenario_id;
    expect(errorsOf(validateResults(doc)).map((e) => e.path)).toContain("trials[4].trial");
  });

  it("rejects trial numbers that skip, since links and marks assume 0 to n-1", () => {
    const doc = loadFixture("bike-shop-v1");
    const id = doc.scenarios[0].id;
    const last = doc.trials.findLastIndex((t: { scenario_id: string }) => t.scenario_id === id);
    doc.trials[last].trial = 7;
    expect(errorsOf(validateResults(doc))).toContainEqual({
      path: "scenarios[0].id",
      message: `trials of scenario "${id}" must be numbered 0 to 4`,
    });
  });

  it("rejects integers that would overflow a Postgres integer column", () => {
    const doc = loadFixture("bike-shop-v1");
    doc.trials[0].tool_calls[0].turn = 2 ** 31;
    expect(errorsOf(validateResults(doc)).map((e) => e.path)).toContain(
      "trials[0].tool_calls[0].turn",
    );
  });

  it("rejects a scenario summary that does not match its trials", () => {
    const doc = loadFixture("bike-shop-v1");
    doc.scenarios[0].summary.passes = 2;
    const errors = errorsOf(validateResults(doc));
    expect(errors).toContainEqual({
      path: "scenarios[0].summary",
      message: expect.stringContaining("summary says 2/5 but the trials give 5/5"),
    });
  });

  it("requires disagreement exactly when a trial is disputed", () => {
    const doc = loadFixture("bike-shop-v2");
    const i = doc.trials.findIndex((t: { status: string }) => t.status === "disputed");
    doc.trials[i].disagreement = null;
    expect(errorsOf(validateResults(doc)).map((e) => e.path)).toContain(
      `trials[${i}].disagreement`,
    );
  });

  it("rejects a judge citation outside the transcript", () => {
    const doc = loadFixture();
    doc.trials[0].judge_verdict.cited_turn = 999;
    expect(errorsOf(validateResults(doc))[0]?.path).toBe("trials[0].judge_verdict.cited_turn");
  });

  it("rejects a non-object document", () => {
    expect(errorsOf(validateResults([1, 2, 3]))[0]?.path).toBe("(root)");
  });
});

describe("forward compatibility within major version 1", () => {
  it("accepts unknown fields but reports them as warnings", () => {
    const doc = loadFixture();
    doc.schema_version = "1.1";
    doc.git_sha = "abc123";
    doc.trials[2].latency_ms = 812;
    const result = validateResults(doc);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warnings).toHaveLength(2);
    expect(result.warnings).toContainEqual({
      path: "(root)",
      message: "unknown field(s): git_sha",
    });
    expect(result.warnings).toContainEqual({
      path: "trials[2]",
      message: "unknown field(s): latency_ms",
    });
    // Unknown top-level keys are not carried into what gets stored.
    expect(result.run).not.toHaveProperty("git_sha");
  });
});

describe("formatPath", () => {
  it("renders zod paths the way a JSON reader would write them", () => {
    expect(formatPath(["trials", 3, "tool_calls", 0, "args"])).toBe("trials[3].tool_calls[0].args");
    expect(formatPath([])).toBe("(root)");
  });
});
