import type { ReactNode } from "react";
import type { TrialDetail } from "@/lib/db/queries/runs";
import { callLabel, previewJson } from "@/lib/format";
import type { TranscriptEvent } from "@/lib/ingest/results-schema";
import type { Annotation, AnnotationIndex } from "@/lib/transcript/annotations";
import { DiffTable } from "./diff-table";
import { JsonView } from "./json-view";

type Call = TrialDetail["toolCalls"][number];

const KIND_LABEL: Record<string, string> = {
  tool_called: "expected call",
  tool_not_called: "forbidden call",
  tool_order: "call order",
  final_state: "final state",
  agent_error: "agent error",
};

export function AnnotationBox({ a, context }: { a: Annotation; context?: string }) {
  return (
    <div className="annot annot--fail" role="note">
      <p className="annot__msg">
        <span className="annot__kind">
          {KIND_LABEL[a.kind] ?? a.kind} failed{context ? `, ${context}` : ""}.
        </span>{" "}
        {a.message}
      </p>
      <DiffTable rows={a.diff} />
      {a.diff.length === 0 && a.reportedDiff.length > 0 && (
        <ul className="reasons">
          {a.reportedDiff.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Short inline args when they fit on a line, collapsible JSON when they do not. */
function Args({ args }: { args: Record<string, unknown> }) {
  const flat = JSON.stringify(args);
  if (flat.length <= 80) return <code className="args">{flat}</code>;
  return <JsonView value={args} />;
}

export type TranscriptProps = {
  events: TranscriptEvent[];
  calls: Call[];
  annotations: AnnotationIndex;
  citedEvent?: number | null;
  judgeReason?: string;
  /** Call index to highlight as the first divergence in a comparison. */
  divergentCall?: number | null;
  compact?: boolean;
  /** Prefix for element ids, so two transcripts can share a page. */
  idPrefix?: string;
};

/**
 * A trial printed as a game score: turn numbers in the gutter, each event numbered with
 * its transcript index (what judges cite), tool calls and their results as indented side
 * lines, and grader annotations in the margin beside the call they concern.
 */
export function Transcript({
  events,
  calls,
  annotations,
  citedEvent = null,
  judgeReason,
  divergentCall = null,
  compact = false,
  idPrefix = "ev",
}: TranscriptProps) {
  const callById = new Map(calls.map((c) => [c.callId, c]));
  const lastEventOfTurn = new Map<number, number>();
  for (const e of events) lastEventOfTurn.set(e.turn, e.index);

  const rows: ReactNode[] = [];
  let currentTurn = 0;
  for (const e of events) {
    const turnStart = e.turn !== currentTurn;
    currentTurn = e.turn;

    const margin: ReactNode[] = [];
    let body: ReactNode;
    let flagged = false;

    if (e.type === "user") {
      body = (
        <p>
          <span className="speaker">User</span>
          {e.text}
        </p>
      );
    } else if (e.type === "note") {
      body = <p>{e.text}</p>;
    } else if (e.type === "assistant") {
      body = (
        <>
          {e.text && (
            <p>
              <span className="speaker">Agent</span>
              {e.text}
            </p>
          )}
          {e.tool_calls.map((tc) => {
            const call = callById.get(tc.id);
            const index = call?.callIndex;
            const anns = index !== undefined ? (annotations.byCall.get(index) ?? []) : [];
            for (const a of anns) {
              margin.push(
                <AnnotationBox key={`a-${a.position}`} a={a} context={callLabel(index)} />,
              );
            }
            if (anns.length) flagged = true;
            const divergent = index !== undefined && index === divergentCall;
            return (
              <div
                key={tc.id}
                id={index !== undefined ? `${idPrefix}-call-${index}` : undefined}
                className={`call${anns.length ? " call--flagged" : ""}${divergent ? " call--divergent" : ""}`}
              >
                <span className="call__head">
                  {!e.text && <span className="speaker">Agent</span>}
                  <span className="muted small">{callLabel(index)}</span>
                  <span className="call__name">{tc.name}</span>
                  {call?.injectedFault && <span className="call__tag">planted fault</span>}
                  {divergent && <span className="divergence-mark">first difference</span>}
                </span>
                <Args args={tc.args} />
              </div>
            );
          })}
        </>
      );
    } else {
      const call = callById.get(e.call_id);
      body = (
        <div
          className={`call call--result${call && call.callIndex === divergentCall ? " call--divergent" : ""}`}
        >
          <span className="call__head">
            <span className="speaker">Tool</span>
            <span className="call__name">{e.name}</span>
            <span className="muted small">result of {callLabel(call?.callIndex)}</span>
            {e.is_error && (
              <span className="call__tag call__tag--error">{e.error_kind ?? "error"}</span>
            )}
            {call?.injectedFault && <span className="call__tag">planted fault</span>}
          </span>
          <JsonView value={e.output} />
        </div>
      );
    }

    const cited = citedEvent === e.index;
    if (cited) {
      margin.push(
        <div className="annot annot--judge" key="judge" role="note">
          <p className="annot__msg">
            <span className="annot__kind">Judge cites this event.</span> {judgeReason}
          </p>
        </div>,
      );
    }

    rows.push(
      <div
        key={e.index}
        id={`${idPrefix}-${e.index}`}
        className={`ev ev--${e.type}${turnStart ? " ev--turn-start" : ""}${cited ? " ev--cited" : ""}${flagged ? " ev--flagged" : ""}`}
      >
        <span className="ev__idx">
          {turnStart && (
            <span className="turn-num">
              <span className="visually-hidden">Turn </span>
              {e.turn}.
            </span>
          )}
          <a href={`#${idPrefix}-${e.index}`} aria-label={`Event ${e.index}`}>
            {e.index}
          </a>
        </span>
        <div className="ev__body">{body}</div>
        {margin.length > 0 && <div className="ev__margin">{margin}</div>}
      </div>,
    );

    const turnAnns =
      lastEventOfTurn.get(e.turn) === e.index ? annotations.byTurn.get(e.turn) : undefined;
    if (turnAnns?.length) {
      rows.push(
        <div className="ev" key={`turn-end-${e.turn}`}>
          <span className="ev__idx" />
          <div className="ev__body muted small">End of turn {e.turn}</div>
          <div className="ev__margin">
            {turnAnns.map((a) => (
              <AnnotationBox key={`a-${a.position}`} a={a} context={`turn ${e.turn}`} />
            ))}
          </div>
        </div>,
      );
    }
  }

  return <div className={`score${compact ? " score--compact" : ""}`}>{rows}</div>;
}

export function callSummary(
  call: { name: string; args: Record<string, unknown> } | undefined,
): string {
  return call ? `${call.name}(${previewJson(call.args, 60)})` : "";
}
