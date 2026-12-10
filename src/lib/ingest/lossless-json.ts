/**
 * agent-gate writes per-trial seeds as 64-bit integers (e.g. 6398086148922890534), which
 * JSON.parse silently rounds to the nearest double. The reviver's third argument (TC39
 * "JSON.parse source text access", Node 21+) exposes the original digits, so integers
 * outside the safe range are kept as decimal strings instead of being corrupted.
 */

type ReviverContext = { source?: string };
type SourceAwareReviver = (
  this: unknown,
  key: string,
  value: unknown,
  context?: ReviverContext,
) => unknown;

export class JsonSyntaxError extends Error {
  override name = "JsonSyntaxError";
}

function keepUnsafeIntegers(_key: string, value: unknown, context?: ReviverContext): unknown {
  if (typeof value === "number" && !Number.isSafeInteger(value) && Number.isInteger(value)) {
    const source = context?.source;
    if (source !== undefined && /^-?\d+$/.test(source)) {
      return source;
    }
  }
  return value;
}

export function parseJsonLossless(text: string): unknown {
  try {
    return JSON.parse(
      text,
      keepUnsafeIntegers as SourceAwareReviver as Parameters<typeof JSON.parse>[1],
    );
  } catch (err) {
    throw new JsonSyntaxError(err instanceof Error ? err.message : String(err));
  }
}
