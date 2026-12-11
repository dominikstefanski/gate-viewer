const dateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "UTC",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** `2026-12-10 18:13 UTC`. Rendered on the server in UTC so every reader sees the same text. */
export function formatTimestamp(d: Date): string {
  const parts = Object.fromEntries(dateFormat.formatToParts(d).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute} UTC`;
}

export function formatProportion(x: number): string {
  return x.toFixed(2);
}

export function formatInterval(low: number, high: number): string {
  return `[${low.toFixed(2)}, ${high.toFixed(2)}]`;
}

export function formatDuration(start: Date, end: Date): string {
  const s = Math.max(0, Math.round((end.getTime() - start.getTime()) / 1000));
  if (s === 0) return "under 1s";
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${String(s % 60).padStart(2, "0")}s`;
}

/** Single-line JSON preview for collapsed views. */
export function previewJson(value: unknown, max = 90): string {
  const text = JSON.stringify(value) ?? "undefined";
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function trialHref(runId: string, scenarioId: string, trial: number): string {
  return `/runs/${encodeURIComponent(runId)}/scenarios/${encodeURIComponent(scenarioId)}/trials/${trial}`;
}

export function runHref(runId: string): string {
  return `/runs/${encodeURIComponent(runId)}`;
}

export function compareHref(
  base: string,
  cand: string,
  extra: Record<string, string> = {},
): string {
  const p = new URLSearchParams({ base, cand, ...extra });
  return `/compare?${p.toString()}`;
}

export function compareScenarioHref(
  base: string,
  cand: string,
  scenarioId: string,
  trials?: { bt?: number | null; ct?: number | null },
): string {
  const p = new URLSearchParams({ base, cand });
  if (trials?.bt != null) p.set("bt", String(trials.bt));
  if (trials?.ct != null) p.set("ct", String(trials.ct));
  return `/compare/${encodeURIComponent(scenarioId)}?${p.toString()}`;
}

/** Route params can arrive percent-encoded; decoding an already-decoded "%" must not throw. */
export function decodeParam(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * A trial index from a URL. Anything but plain digits is rejected, and so is anything
 * past nine digits: Postgres would refuse it as an integer and the page would 500.
 */
export function parseTrialIndex(value: string | string[] | undefined): number | null {
  const v = Array.isArray(value) ? value[0] : value;
  return v !== undefined && /^\d{1,9}$/.test(v) ? Number(v) : null;
}

export function scenarioHref(runId: string, scenarioId: string): string {
  return `/runs/${encodeURIComponent(runId)}/scenarios/${encodeURIComponent(scenarioId)}`;
}

/**
 * agent-gate stores tool_calls[].index 0-based but numbers calls from 1 in its messages
 * ("matched call #1 (turn 1)"). The UI follows the messages so the two never disagree.
 */
export function callLabel(index: number | null | undefined): string {
  return index == null ? "call #?" : `call #${index + 1}`;
}
