import type { TrialDetail } from "@/lib/db/queries/runs";
import { alignByIndex, type FirstDifference } from "@/lib/transcript/first-difference";

export type Call = TrialDetail["toolCalls"][number];

/** Top-level argument keys, with the ones that differ from the other side marked. */
function CallCell({
  call,
  changed,
  turnChanged = false,
}: {
  call: Call | undefined;
  changed: Set<string>;
  turnChanged?: boolean;
}) {
  if (!call) return <span className="absent">no call</span>;
  return (
    <>
      <span className="call__name">{call.name}</span>{" "}
      <span className={`muted small${turnChanged ? " changed" : ""}`}>turn {call.turn}</span>
      <div className="args">
        {Object.entries(call.args).map(([k, v]) => (
          <div key={k} className={changed.has(k) ? "changed" : undefined}>
            {k}: {JSON.stringify(v)}
            {changed.has(k) && <span className="visually-hidden"> (differs)</span>}
          </div>
        ))}
      </div>
    </>
  );
}

/**
 * Tool-call args come back from a jsonb column, which reorders keys; the transcript is
 * stored as json and keeps the agent's order, so display args are taken from there.
 */
export function withTranscriptArgs(d: TrialDetail): Call[] {
  const byId = new Map<string, Record<string, unknown>>();
  for (const e of d.trial.transcript) {
    if (e.type === "assistant") for (const tc of e.tool_calls) byId.set(tc.id, tc.args);
  }
  return d.toolCalls.map((c) => ({ ...c, args: byId.get(c.callId) ?? c.args }));
}

export function MoveList({
  base,
  cand,
  diff,
}: {
  base: Call[];
  cand: Call[];
  diff: FirstDifference | null;
}) {
  const changed = new Set(
    diff?.kind === "args" ? diff.paths.map((p) => p.split(/[.[]/)[0] ?? p) : [],
  );
  return (
    <table className="moves">
      <colgroup>
        <col className="moves__idx" />
        <col />
        <col />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">Call</th>
          <th scope="col">Base</th>
          <th scope="col">Candidate</th>
        </tr>
      </thead>
      <tbody>
        {alignByIndex(base, cand).map((row) => {
          const isDiv = diff?.index === row.index;
          const after = diff !== null && row.index > diff.index;
          return (
            <tr key={row.index} className={isDiv ? "is-divergent" : after ? "is-after" : undefined}>
              <td>#{row.index + 1}</td>
              <td>
                {isDiv && <span className="divergence-mark">first difference</span>}
                <CallCell
                  call={row.base}
                  changed={isDiv ? changed : new Set()}
                  turnChanged={isDiv && diff?.kind === "turn"}
                />
              </td>
              <td>
                <CallCell
                  call={row.candidate}
                  changed={isDiv ? changed : new Set()}
                  turnChanged={isDiv && diff?.kind === "turn"}
                />
              </td>
            </tr>
          );
        })}
        {base.length === 0 && cand.length === 0 && (
          <tr>
            <td colSpan={3} className="muted">
              Neither trial called a tool.
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

/** One sentence under the "Tool calls" heading saying where the two trials part ways. */
export function describeDifference(
  diff: FirstDifference | null,
  base: readonly Call[],
  cand: readonly Call[],
): string {
  if (diff === null) {
    return "Same tool calls and arguments in both trials. The difference is in the text or the tool results.";
  }
  const n = diff.index + 1;
  switch (diff.kind) {
    case "name":
      return `At call #${n} the base called ${base[diff.index]?.name} and the candidate called ${cand[diff.index]?.name}.`;
    case "args":
      return `At call #${n} both called ${base[diff.index]?.name}, with different ${diff.paths.join(", ")}.`;
    case "turn":
      return `Call #${n} is the same ${base[diff.index]?.name} call, but the base made it in turn ${diff.baseTurn} and the candidate in turn ${diff.candidateTurn}.`;
    case "only_in_base":
      return `The candidate stopped after ${diff.index} calls. The base went on to call ${base[diff.index]?.name}.`;
    case "only_in_candidate":
      return `The base stopped after ${diff.index} calls. The candidate went on to call ${cand[diff.index]?.name}.`;
  }
}
