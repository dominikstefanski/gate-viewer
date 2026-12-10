import { jsonEqual } from "./json-equal";

/**
 * Expected-vs-actual diff for assertion display. It follows agent-gate's matchers.match
 * rules (subset/exact objects, positional arrays, $regex/$any/$type/$contains/$one_of,
 * true !== 1) but returns a row for every expected leaf, matching ones included, so the
 * UI can show the whole expectation beside the call rather than only the failing paths.
 */

export type MatchMode = "subset" | "exact";

export type DiffRow = {
  path: string;
  status: "match" | "mismatch" | "missing" | "unexpected";
  expected: unknown;
  actual: unknown;
  /** Human rendering of a matcher, e.g. `string matching /^2027/`. */
  matcher?: string;
};

const OPERATORS = new Set(["$regex", "$any", "$type", "$contains", "$one_of"]);
const MISSING = Symbol("missing");

type Matcher = [op: string, arg: unknown];

function asMatcher(value: unknown): Matcher | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (entries.length !== 1) return null;
  const [op, arg] = entries[0] as [string, unknown];
  return OPERATORS.has(op) ? [op, arg] : null;
}

export function describeMatcher([op, arg]: Matcher): string {
  switch (op) {
    case "$any":
      return "any value";
    case "$regex":
      return `string matching /${String(arg)}/`;
    case "$type":
      return `any ${String(arg)}`;
    case "$contains":
      return `containing ${JSON.stringify(arg)}`;
    default:
      return `one of ${JSON.stringify(arg)}`;
  }
}

function jsonType(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (typeof v === "number") return Number.isInteger(v) ? "integer" : "number";
  return typeof v;
}

function matcherHolds([op, arg]: Matcher, actual: unknown): boolean {
  switch (op) {
    case "$any":
      return true;
    case "$regex":
      // agent-gate uses Python's re.search; the common subset of syntax behaves the same.
      try {
        return typeof actual === "string" && new RegExp(String(arg)).test(actual);
      } catch {
        return false;
      }
    case "$type": {
      const t = jsonType(actual);
      return arg === "number" ? t === "integer" || t === "number" : t === arg;
    }
    case "$contains":
      if (typeof actual === "string") return typeof arg === "string" && actual.includes(arg);
      if (Array.isArray(actual)) return actual.some((item) => valuesMatch(arg, item, "subset"));
      return false;
    case "$one_of":
      return Array.isArray(arg) && arg.some((option) => valuesMatch(option, actual, "exact"));
    default:
      return false;
  }
}

export function valuesMatch(expected: unknown, actual: unknown, mode: MatchMode): boolean {
  return diffValues(expected, actual, mode).every((r) => r.status === "match");
}

export function diffValues(
  expected: unknown,
  actual: unknown,
  mode: MatchMode = "subset",
): DiffRow[] {
  const rows: DiffRow[] = [];
  walk(expected, actual, mode, "", rows);
  return rows;
}

function walk(
  expected: unknown,
  actual: unknown | typeof MISSING,
  mode: MatchMode,
  path: string,
  rows: DiffRow[],
): void {
  const where = path || "(value)";
  const shownActual = actual === MISSING ? undefined : actual;
  const matcher = asMatcher(expected);
  if (matcher) {
    const ok = actual !== MISSING && matcherHolds(matcher, actual);
    rows.push({
      path: where,
      status: actual === MISSING ? "missing" : ok ? "match" : "mismatch",
      expected,
      actual: shownActual,
      matcher: describeMatcher(matcher),
    });
    return;
  }
  if (actual === MISSING) {
    rows.push({ path: where, status: "missing", expected, actual: undefined });
    return;
  }
  if (expected !== null && typeof expected === "object" && !Array.isArray(expected)) {
    if (actual === null || typeof actual !== "object" || Array.isArray(actual)) {
      rows.push({ path: where, status: "mismatch", expected, actual });
      return;
    }
    const exp = expected as Record<string, unknown>;
    const act = actual as Record<string, unknown>;
    for (const key of Object.keys(exp)) {
      walk(
        exp[key],
        Object.hasOwn(act, key) ? act[key] : MISSING,
        mode,
        path ? `${path}.${key}` : key,
        rows,
      );
    }
    if (mode === "exact") {
      for (const key of Object.keys(act)) {
        if (!Object.hasOwn(exp, key)) {
          rows.push({
            path: path ? `${path}.${key}` : key,
            status: "unexpected",
            expected: undefined,
            actual: act[key],
          });
        }
      }
    }
    return;
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) {
      rows.push({ path: where, status: "mismatch", expected, actual });
      return;
    }
    expected.forEach((e, i) => {
      walk(e, actual[i], mode, `${path}[${i}]`, rows);
    });
    return;
  }
  rows.push({
    path: where,
    status: jsonEqual(expected, actual) ? "match" : "mismatch",
    expected,
    actual,
  });
}
