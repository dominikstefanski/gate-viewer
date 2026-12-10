import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonView } from "@/components/json-view";
import { GateVerdict, TrialMarks, TrialStatus } from "@/components/status";
import { AnnotationBox, Transcript } from "@/components/transcript";
import { getDb } from "@/lib/db/client";
import { getRun, getTrial } from "@/lib/db/queries/runs";
import { decodeParam, runHref } from "@/lib/format";
import { indexFailedAssertions } from "@/lib/transcript/annotations";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ runId: string; scenarioId: string; trial: string }> };

async function load(params: Props["params"]) {
  const p = await params;
  const trialIndex = Number(p.trial);
  if (!Number.isInteger(trialIndex) || trialIndex < 0) return null;
  const runId = decodeParam(p.runId);
  const db = getDb();
  const [run, detail] = await Promise.all([
    getRun(db, runId),
    getTrial(db, runId, decodeParam(p.scenarioId), trialIndex),
  ]);
  return run && detail ? { run, detail } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await params;
  return { title: `${decodeParam(p.scenarioId)} #${p.trial}` };
}

export default async function TrialPage({ params }: Props) {
  const loaded = await load(params);
  if (!loaded) notFound();
  const { run, detail } = loaded;
  const { trial, scenario, verdict } = detail;
  const annotations = indexFailedAssertions(detail);
  const failed = detail.assertions.filter((a) => !a.passed);

  return (
    <>
      <div className="page-head">
        <nav className="crumbs" aria-label="Breadcrumb">
          <Link href="/">Runs</Link>
          <span aria-hidden="true">/</span>
          <Link href={runHref(run.id)}>
            {run.agentLabel} <span className="id">{run.id}</span>
          </Link>
          <span aria-hidden="true">/</span>
          <span>{scenario.scenarioId}</span>
        </nav>
        <h1>
          {scenario.scenarioId} <span className="muted">trial {trial.trialIndex}</span>
        </h1>
        <p className="muted">{scenario.description}</p>
        <dl className="facts">
          <div>
            <dt>Trial</dt>
            <dd>
              <TrialStatus status={trial.status} disagreement={trial.disagreement} />
            </dd>
          </div>
          <div>
            <dt>All trials</dt>
            <dd>
              <TrialMarks
                runId={run.id}
                scenarioId={scenario.scenarioId}
                statuses={detail.siblings.map((s) => s.status)}
                current={trial.trialIndex}
              />
            </dd>
          </div>
          <div>
            <dt>Scenario</dt>
            <dd>
              {scenario.passes}/{scenario.trials} passed, gate{" "}
              <GateVerdict passed={scenario.gatePassed} />
            </dd>
          </div>
          <div>
            <dt>Code assertions</dt>
            <dd>
              {detail.assertions.length - failed.length}/{detail.assertions.length} passed
            </dd>
          </div>
          <div>
            <dt>Seed</dt>
            <dd className="mono">{trial.seed}</dd>
          </div>
        </dl>
      </div>

      {verdict && (
        <section className="section" aria-labelledby="judge-h">
          <h2 id="judge-h">Judge</h2>
          <div className="annot annot--judge">
            <span>
              <span
                className={`verdict verdict--${verdict.passed === null ? "neutral" : verdict.passed ? "pass" : "fail"}`}
              >
                {verdict.passed === null ? "no verdict" : verdict.passed ? "pass" : "fail"}
              </span>{" "}
              <span className="muted">from {verdict.judge}</span>
              {verdict.citedTurn !== null && (
                <>
                  {" · "}
                  <a href={`#ev-${verdict.citedTurn}`}>cites event {verdict.citedTurn}</a>
                </>
              )}
            </span>
            <span className="annot__msg">{verdict.reason}</span>
            {verdict.error && <span className="verdict verdict--fail">{verdict.error}</span>}
          </div>
          {trial.status === "disputed" && (
            <p className="note small" style={{ marginTop: "var(--space-2)" }}>
              The code assertions and the judge disagree on this trial. Under this run's policy it
              counts as {trial.countsAsPass ? "a pass" : "a failure"}.
            </p>
          )}
        </section>
      )}

      <section className="section" aria-labelledby="transcript-h">
        <h2 id="transcript-h">Transcript</h2>
        {trial.error && <p className="note note--fail">Agent raised: {trial.error}</p>}
        <Transcript
          events={trial.transcript}
          calls={detail.toolCalls}
          annotations={annotations}
          citedEvent={verdict?.citedTurn}
          judgeReason={verdict?.reason}
        />
      </section>

      <section className="section" aria-labelledby="end-h">
        <h2 id="end-h">After the last turn</h2>
        {annotations.atEnd.length > 0 && (
          <div
            style={{
              display: "grid",
              gap: "var(--space-2)",
              maxWidth: "52rem",
              marginBottom: "var(--space-4)",
            }}
          >
            {annotations.atEnd.map((a) => (
              <AnnotationBox key={a.position} a={a} />
            ))}
          </div>
        )}
        <JsonView value={trial.finalState} label="final_state" />
      </section>

      <section className="section" aria-labelledby="assertions-h">
        <h2 id="assertions-h">All assertions</h2>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th scope="col">Kind</th>
                <th scope="col">Result</th>
                <th scope="col">Message</th>
              </tr>
            </thead>
            <tbody>
              {detail.assertions.map((a) => (
                <tr key={a.position}>
                  <td className="mono small">{a.kind}</td>
                  <td>
                    <span className={`verdict verdict--${a.passed ? "pass" : "fail"}`}>
                      {a.passed ? "pass" : "fail"}
                    </span>
                  </td>
                  <td className="small">{a.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section" aria-labelledby="scenario-h">
        <h2 id="scenario-h">Scenario definition</h2>
        {scenario.rubric && (
          <p className="small" style={{ maxWidth: "70ch", marginBottom: "var(--space-2)" }}>
            <span className="muted">Rubric: </span>
            {scenario.rubric}
          </p>
        )}
        <JsonView value={scenario.expect} label="expect" />
      </section>
    </>
  );
}
