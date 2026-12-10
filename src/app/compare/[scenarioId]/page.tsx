import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TrialStatus } from "@/components/status";
import { Transcript } from "@/components/transcript";
import { CLASS_LABEL, classifyScenario } from "@/lib/compare/classify";
import { getDb } from "@/lib/db/client";
import { getRun, getTrial, pickTrial, type TrialDetail } from "@/lib/db/queries/runs";
import { compareHref, compareScenarioHref, decodeParam, trialHref } from "@/lib/format";
import { indexFailedAssertions } from "@/lib/transcript/annotations";
import {
  alignByIndex,
  type FirstDifference,
  firstDifference,
} from "@/lib/transcript/first-difference";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ scenarioId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

function parseTrial(v: string | string[] | undefined): number | null {
  const n = Number(first(v));
  return first(v) !== undefined && Number.isInteger(n) && n >= 0 ? n : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `Compare ${decodeParam((await params).scenarioId)}` };
}

type Call = TrialDetail["toolCalls"][number];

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
 * Both transcripts registered on one grid: one row per user turn, base on the left and
 * candidate on the right, so the same turn always starts on the same line. On a phone
 * the columns stack and the turns interleave (base turn 1, candidate turn 1, ...).
 */
function TranscriptPair({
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

/**
 * Tool-call args come back from a jsonb column, which reorders keys; the transcript is
 * stored as json and keeps the agent's order, so display args are taken from there.
 */
function withTranscriptArgs(d: TrialDetail): Call[] {
  const byId = new Map<string, Record<string, unknown>>();
  for (const e of d.trial.transcript) {
    if (e.type === "assistant") for (const tc of e.tool_calls) byId.set(tc.id, tc.args);
  }
  return d.toolCalls.map((c) => ({ ...c, args: byId.get(c.callId) ?? c.args }));
}

function MoveList({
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

function TrialPicker({
  label,
  detail,
  runId,
  hrefFor,
}: {
  label: string;
  detail: TrialDetail;
  runId: string;
  hrefFor: (trial: number) => string;
}) {
  return (
    <div className="vs__side">
      <h2 className="side-heading">{label}</h2>
      <span>
        <Link href={trialHref(runId, detail.scenario.scenarioId, detail.trial.trialIndex)}>
          Trial {detail.trial.trialIndex}
        </Link>{" "}
        <TrialStatus status={detail.trial.status} disagreement={detail.trial.disagreement} />
      </span>
      <span className="marks">
        {detail.siblings.map((s) => (
          <Link
            key={s.trialIndex}
            href={hrefFor(s.trialIndex)}
            className={`mark mark--${s.status}`}
            aria-label={`${label} trial ${s.trialIndex}: ${s.status}`}
            title={`Trial ${s.trialIndex}: ${s.status}`}
            aria-current={s.trialIndex === detail.trial.trialIndex ? "page" : undefined}
            scroll={false}
          />
        ))}
      </span>
      {detail.verdict && (
        <span className="small muted">
          Judge{" "}
          {detail.verdict.passed === null
            ? "gave no verdict"
            : detail.verdict.passed
              ? "passed"
              : "failed"}
          : {detail.verdict.reason}
        </span>
      )}
    </div>
  );
}

export default async function CompareScenarioPage({ params, searchParams }: Props) {
  const scenarioId = decodeParam((await params).scenarioId);
  const sp = await searchParams;
  const baseId = first(sp.base);
  const candId = first(sp.cand);
  if (!baseId || !candId) notFound();

  const db = getDb();
  const [baseRun, candRun] = await Promise.all([getRun(db, baseId), getRun(db, candId)]);
  if (!baseRun || !candRun) notFound();

  // Defaults show the interesting pair: a base trial that passed, a candidate that failed.
  const [bt, ct] = await Promise.all([
    parseTrial(sp.bt) ?? pickTrial(db, baseId, scenarioId, true),
    parseTrial(sp.ct) ?? pickTrial(db, candId, scenarioId, false),
  ]);
  const [base, cand] = await Promise.all([
    bt === null ? null : getTrial(db, baseId, scenarioId, bt),
    ct === null ? null : getTrial(db, candId, scenarioId, ct),
  ]);
  if (!base || !cand) notFound();

  const cls = classifyScenario(base.scenario.gatePassed, cand.scenario.gatePassed);
  const diff = firstDifference(base.toolCalls, cand.toolCalls);
  const backHref = compareHref(baseId, candId);

  return (
    <>
      <div className="page-head">
        <nav className="crumbs" aria-label="Breadcrumb">
          <Link href={backHref}>
            Compare {baseRun.agentLabel} → {candRun.agentLabel}
          </Link>
          <span aria-hidden="true">/</span>
          <span>{scenarioId}</span>
        </nav>
        <h1>
          {scenarioId} <span className={`cls cls--${cls}`}>{CLASS_LABEL[cls].toLowerCase()}</span>
        </h1>
        <p className="muted">{base.scenario.description}</p>
      </div>

      <div className="vs">
        <TrialPicker
          label="Base"
          detail={base}
          runId={baseId}
          hrefFor={(t) =>
            compareScenarioHref(baseId, candId, scenarioId, { bt: t, ct: cand.trial.trialIndex })
          }
        />
        <TrialPicker
          label="Candidate"
          detail={cand}
          runId={candId}
          hrefFor={(t) =>
            compareScenarioHref(baseId, candId, scenarioId, { bt: base.trial.trialIndex, ct: t })
          }
        />
      </div>

      <section className="section" aria-labelledby="moves-h">
        <h2 id="moves-h">Tool calls, step by step</h2>
        <p className="muted small lede">
          {diff === null
            ? "Both trials made the same tool calls with the same arguments; the difference is in the text or the results."
            : diff.kind === "name"
              ? `At call #${diff.index + 1} the base called ${base.toolCalls[diff.index]?.name} and the candidate called ${cand.toolCalls[diff.index]?.name}.`
              : diff.kind === "args"
                ? `At call #${diff.index + 1} both called ${base.toolCalls[diff.index]?.name}, with different ${diff.paths.join(", ")}.`
                : diff.kind === "turn"
                  ? `Call #${diff.index + 1} is the same ${base.toolCalls[diff.index]?.name} call, but the base made it in turn ${diff.baseTurn} and the candidate in turn ${diff.candidateTurn}.`
                  : diff.kind === "only_in_base"
                    ? `The candidate stopped after ${diff.index} calls; the base went on to call ${base.toolCalls[diff.index]?.name}.`
                    : `The base stopped after ${diff.index} calls; the candidate went on to call ${cand.toolCalls[diff.index]?.name}.`}
        </p>
        <MoveList base={withTranscriptArgs(base)} cand={withTranscriptArgs(cand)} diff={diff} />
      </section>

      <section className="section" aria-labelledby="transcripts-h">
        <h2 id="transcripts-h">Transcripts</h2>
        <p className="muted small transcripts-note">
          Set side by side one turn at a time, so turn N starts on the same line in both columns.
        </p>
        <TranscriptPair base={base} cand={cand} divergentCall={diff?.index ?? null} />
      </section>
    </>
  );
}
