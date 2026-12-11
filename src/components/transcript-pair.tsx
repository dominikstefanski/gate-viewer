import type { TrialDetail } from "@/lib/db/queries/runs";
import { indexFailedAssertions } from "@/lib/transcript/annotations";
import { Transcript } from "./transcript";

/**
 * Both transcripts registered on one grid: one row per user turn, base on the left and
 * candidate on the right, so the same turn always starts on the same line. On a phone
 * the columns stack and the turns interleave (base turn 1, candidate turn 1, ...).
 */
export function TranscriptPair({
  base,
  cand,
  divergentCall,
}: {
  base: TrialDetail;
  cand: TrialDetail;
  divergentCall: number | null;
}) {
  const turns = [
    ...new Set([...base.trial.transcript, ...cand.trial.transcript].map((e) => e.turn)),
  ].sort((x, y) => x - y);
  const sides = [
    { label: "Base", d: base, prefix: "b", annotations: indexFailedAssertions(base) },
    { label: "Candidate", d: cand, prefix: "c", annotations: indexFailedAssertions(cand) },
  ];
  return (
    <div className="pair">
      <div className="pair__row pair__head">
        {sides.map((side) => (
          <h3 key={side.prefix}>
            {side.label}, trial {side.d.trial.trialIndex}
          </h3>
        ))}
      </div>
      {turns.map((turn) => (
        <div className="pair__row" key={turn}>
          {sides.map((side) => {
            const events = side.d.trial.transcript.filter((e) => e.turn === turn);
            return (
              <div className="pair__cell" key={side.prefix}>
                <span className="pair__side-name">{side.label}</span>
                {events.length === 0 ? (
                  <p className="muted small">No events in turn {turn}.</p>
                ) : (
                  <Transcript
                    events={events}
                    calls={side.d.toolCalls}
                    annotations={side.annotations}
                    citedEvent={side.d.verdict?.citedTurn}
                    judgeReason={side.d.verdict?.reason}
                    divergentCall={divergentCall}
                    compact
                    idPrefix={side.prefix}
                  />
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
