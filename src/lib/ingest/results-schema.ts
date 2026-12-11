import { z } from "zod";
import {
  countsAsPass,
  DISAGREEMENT_POLICIES,
  DISAGREEMENTS,
  TRIAL_STATUSES,
} from "@/lib/gate-policy";

/**
 * zod mirror of agent-gate's schema/results.schema.json (version 1.x).
 *
 * agent-gate's published schema no longer closes its objects: no object sets
 * additionalProperties, and its versioning note says additive optional fields keep the major
 * version, so a consumer must ignore fields it does not know. Within 1.x it already writes
 * fields this mirror does not model, such as trials[].counts_as_pass and
 * assertions[].call_index (both absent in older files). A viewer that rejected unknown keys
 * would break on such a file, so the schema is built twice: strict, to report unknown keys
 * as warnings, and lenient (unknown keys stripped), which is what actually gets stored.
 * See validateResults(). gate-viewer does not read counts_as_pass: it derives pass status
 * itself from status, disagreement and on_disagreement (see countsAsPass).
 */

const unit = z.number().min(0).max(1);
// Counts, indexes and turns land in Postgres integer columns.
const INT32_MAX = 2_147_483_647;
const count = z.number().int().min(0).max(INT32_MAX);
const positive = z.number().int().min(1).max(INT32_MAX);
// Seeds are 64-bit; lossless-json hands unsafe integers over as digit strings.
const bigInteger = z.union([z.number().int(), z.string().regex(/^-?\d+$/)]).transform(String);
const jsonObject = z.record(z.string(), z.unknown());

function build(strict: boolean) {
  const obj = <T extends z.ZodRawShape>(shape: T) =>
    strict ? z.strictObject(shape) : z.object(shape);

  const rate = obj({
    trials: count,
    passes: count,
    pass_rate: unit,
    ci_low: unit,
    ci_high: unit,
  });

  const scenario = obj({
    id: z.string().min(1),
    description: z.string(),
    toolset: z.string(),
    source: z.string().nullable(),
    tags: z.array(z.string()),
    turns: z.array(z.string()).min(1),
    rubric: z.string().nullable(),
    expect: z.array(
      jsonObject.refine((o) => Object.keys(o).length === 1, "an expectation has exactly one key"),
    ),
    summary: obj({
      trials: positive,
      passes: count,
      pass_rate: unit,
      ci_low: unit,
      ci_high: unit,
      disputed: count,
      judge_errors: count,
      gate_passed: z.boolean(),
    }),
  });

  // Events are open in the JSON Schema too, so they keep unknown keys in both modes.
  const eventBase = { index: count, turn: positive };
  const event = z.discriminatedUnion("type", [
    z.looseObject({ ...eventBase, type: z.literal("user"), text: z.string() }),
    z.looseObject({ ...eventBase, type: z.literal("note"), text: z.string() }),
    z.looseObject({
      ...eventBase,
      type: z.literal("assistant"),
      text: z.string(),
      tool_calls: z.array(z.strictObject({ id: z.string(), name: z.string(), args: jsonObject })),
    }),
    z.looseObject({
      ...eventBase,
      type: z.literal("tool_result"),
      call_id: z.string(),
      name: z.string(),
      output: z.unknown(),
      is_error: z.boolean(),
      error_kind: z.string().nullable().optional(),
    }),
  ]);

  const toolCall = obj({
    index: count,
    turn: positive,
    id: z.string(),
    name: z.string(),
    args: jsonObject,
    result: z.unknown(),
    is_error: z.boolean(),
    error_kind: z.string().nullable(),
    injected_fault: z.boolean(),
  });

  const assertion = obj({
    kind: z.enum(["tool_called", "tool_not_called", "tool_order", "final_state", "agent_error"]),
    passed: z.boolean(),
    message: z.string(),
    expected: z.unknown(),
    actual: z.unknown(),
    diff: z.array(z.string()),
  });

  const verdict = obj({
    passed: z.boolean().nullable(),
    reason: z.string(),
    cited_turn: count.nullable(),
    judge: z.string(),
    error: z.string().nullable(),
  });

  const trial = obj({
    scenario_id: z.string(),
    trial: count,
    seed: bigInteger,
    status: z.enum(TRIAL_STATUSES),
    disagreement: z.enum(DISAGREEMENTS).nullable(),
    code_passed: z.boolean(),
    error: z.string().nullable(),
    transcript: z.array(event),
    tool_calls: z.array(toolCall),
    final_state: jsonObject,
    assertions: z.array(assertion),
    judge_verdict: verdict.nullable(),
  });

  return obj({
    schema_version: z
      .string()
      .regex(/^1\.\d+$/, "unsupported schema_version; gate-viewer reads agent-gate results 1.x"),
    run_id: z.string().min(1).max(128),
    started_at: z.iso.datetime({ offset: true }),
    finished_at: z.iso.datetime({ offset: true }),
    agent: obj({ label: z.string() }),
    judge: obj({ label: z.string() }).nullable(),
    config: obj({
      trials_per_scenario: positive,
      base_seed: bigInteger,
      gate: obj({
        min_lower_bound: unit,
        suite_min_lower_bound: unit,
        confidence: z.number().gt(0).lt(1),
        on_disagreement: z.enum(DISAGREEMENT_POLICIES),
      }),
    }),
    gate: obj({ passed: z.boolean(), reasons: z.array(z.string()), suite: rate }),
    scenarios: z.array(scenario),
    trials: z.array(trial),
    metadata: jsonObject,
  }).superRefine((run, ctx) => {
    // Cross-record rules the JSON Schema cannot express. Each one guards an assumption
    // the database or the compare query relies on.
    const scenarioIds = new Map<string, number>();
    run.scenarios.forEach((s, i) => {
      if (scenarioIds.has(s.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["scenarios", i, "id"],
          message: `duplicate scenario id "${s.id}"`,
        });
      }
      scenarioIds.set(s.id, i);
    });

    const seenTrials = new Set<string>();
    const perScenario = new Map<string, { trials: number; passes: number; maxIndex: number }>();
    run.trials.forEach((t, i) => {
      if (!scenarioIds.has(t.scenario_id)) {
        ctx.addIssue({
          code: "custom",
          path: ["trials", i, "scenario_id"],
          message: `trial refers to unknown scenario "${t.scenario_id}"`,
        });
      }
      const key = `${t.scenario_id}\u0000${t.trial}`;
      if (seenTrials.has(key)) {
        ctx.addIssue({
          code: "custom",
          path: ["trials", i, "trial"],
          message: `duplicate trial ${t.trial} for scenario "${t.scenario_id}"`,
        });
      }
      seenTrials.add(key);
      if ((t.status === "disputed") !== (t.disagreement !== null)) {
        ctx.addIssue({
          code: "custom",
          path: ["trials", i, "disagreement"],
          message: 'disagreement must be set exactly when status is "disputed"',
        });
      }
      const cited = t.judge_verdict?.cited_turn;
      if (cited != null && cited >= t.transcript.length) {
        ctx.addIssue({
          code: "custom",
          path: ["trials", i, "judge_verdict", "cited_turn"],
          message: `cited_turn ${cited} is outside the transcript (${t.transcript.length} events)`,
        });
      }
      // tool_calls has primary key (trial_id, call_index) and the compare query joins on it.
      const callIndexes = new Set<number>();
      t.tool_calls.forEach((c, j) => {
        if (callIndexes.has(c.index)) {
          ctx.addIssue({
            code: "custom",
            path: ["trials", i, "tool_calls", j, "index"],
            message: `duplicate tool call index ${c.index} in trial ${t.trial} of scenario "${t.scenario_id}"`,
          });
        } else if (c.index !== j) {
          // The SQL pairs calls by index and firstDifference() by position. They only
          // agree when the two are the same.
          ctx.addIssue({
            code: "custom",
            path: ["trials", i, "tool_calls", j, "index"],
            message: `tool call ${j} has index ${c.index}. Indexes must run 0, 1, 2 in array order`,
          });
        }
        callIndexes.add(c.index);
      });
      const agg = perScenario.get(t.scenario_id) ?? { trials: 0, passes: 0, maxIndex: -1 };
      agg.trials += 1;
      agg.maxIndex = Math.max(agg.maxIndex, t.trial);
      if (countsAsPass(t.status, t.disagreement, run.config.gate.on_disagreement)) agg.passes += 1;
      perScenario.set(t.scenario_id, agg);
    });

    run.scenarios.forEach((s, i) => {
      const agg = perScenario.get(s.id) ?? { trials: 0, passes: 0, maxIndex: -1 };
      // Trial links and marks are built from 0..n-1; with no duplicates (checked above),
      // a highest index of n-1 means the indexes are exactly that range.
      if (agg.trials > 0 && agg.maxIndex !== agg.trials - 1) {
        ctx.addIssue({
          code: "custom",
          path: ["scenarios", i, "id"],
          message: `trials of scenario "${s.id}" must be numbered 0 to ${agg.trials - 1}`,
        });
      }
      if (agg.trials !== s.summary.trials || agg.passes !== s.summary.passes) {
        ctx.addIssue({
          code: "custom",
          path: ["scenarios", i, "summary"],
          message: `summary says ${s.summary.passes}/${s.summary.trials} but the trials give ${agg.passes}/${agg.trials} under on_disagreement="${run.config.gate.on_disagreement}"`,
        });
      }
    });

    if (run.gate.suite.trials !== run.trials.length) {
      ctx.addIssue({
        code: "custom",
        path: ["gate", "suite", "trials"],
        message: `gate.suite.trials is ${run.gate.suite.trials} but the file has ${run.trials.length} trials`,
      });
    }
  });
}

export const strictResultsSchema = build(true);
export const resultsSchema = build(false);

export type RunResults = z.output<typeof resultsSchema>;
export type ResultsTrial = RunResults["trials"][number];
export type TranscriptEvent = ResultsTrial["transcript"][number];

export type ValidationIssue = { path: string; message: string };

export type ValidationResult =
  | { ok: true; run: RunResults; warnings: ValidationIssue[] }
  | { ok: false; errors: ValidationIssue[] };

/** `trials[3].tool_calls[0].args` style paths, which read better in a curl response. */
export function formatPath(path: ReadonlyArray<PropertyKey>): string {
  let out = "";
  for (const part of path) {
    if (typeof part === "number") out += `[${part}]`;
    else out += out === "" ? String(part) : `.${String(part)}`;
  }
  return out === "" ? "(root)" : out;
}

const MAX_REPORTED_ISSUES = 50;

function toIssues(error: z.ZodError): ValidationIssue[] {
  return error.issues.map((issue) => {
    if (issue.code === "unrecognized_keys") {
      return {
        path: formatPath(issue.path),
        message: `unknown field(s): ${issue.keys.join(", ")}`,
      };
    }
    return { path: formatPath(issue.path), message: issue.message };
  });
}

export function validateResults(input: unknown): ValidationResult {
  const lenient = resultsSchema.safeParse(input);
  if (!lenient.success) {
    return { ok: false, errors: toIssues(lenient.error).slice(0, MAX_REPORTED_ISSUES) };
  }
  const strict = strictResultsSchema.safeParse(input);
  const warnings = strict.success ? [] : toIssues(strict.error).slice(0, MAX_REPORTED_ISSUES);
  return { ok: true, run: lenient.data, warnings };
}
