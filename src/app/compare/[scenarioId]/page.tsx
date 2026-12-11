import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { describeDifference, MoveList, withTranscriptArgs } from "@/components/move-list";
import { TranscriptPair } from "@/components/transcript-pair";
import { TrialPicker } from "@/components/trial-picker";
import { CLASS_LABEL, classifyScenario } from "@/lib/compare/classify";
import { getDb } from "@/lib/db/client";
import { getRun, getTrial, pickTrial } from "@/lib/db/queries/runs";
import { compareHref, compareScenarioHref, decodeParam, parseTrialIndex } from "@/lib/format";
import { firstDifference } from "@/lib/transcript/first-difference";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ scenarioId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `Compare ${decodeParam((await params).scenarioId)}` };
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
    parseTrialIndex(sp.bt) ?? pickTrial(db, baseId, scenarioId, true),
    parseTrialIndex(sp.ct) ?? pickTrial(db, candId, scenarioId, false),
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
        <h2 id="moves-h">Tool calls</h2>
        <p className="muted small lede">
          {describeDifference(diff, base.toolCalls, cand.toolCalls)}
        </p>
        <MoveList base={withTranscriptArgs(base)} cand={withTranscriptArgs(cand)} diff={diff} />
      </section>

      <section className="section" aria-labelledby="transcripts-h">
        <h2 id="transcripts-h">Transcripts</h2>
        <p className="muted small transcripts-note">Aligned by turn.</p>
        <TranscriptPair base={base} cand={cand} divergentCall={diff?.index ?? null} />
      </section>
    </>
  );
}
