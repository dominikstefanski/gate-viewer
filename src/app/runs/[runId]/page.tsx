import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { RateWithInterval } from "@/components/interval";
import { RunFacts } from "@/components/run-facts";
import { ScenariosSection } from "@/components/scenarios-section";
import { GateVerdict } from "@/components/status";
import { TableSkeleton } from "@/components/table-skeleton";
import { getDb } from "@/lib/db/client";
import { getRun } from "@/lib/db/queries/runs";
import { decodeParam } from "@/lib/format";
import { parseTableState } from "@/lib/scenario-table";
import { wilsonInterval } from "@/lib/stats/wilson";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ runId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { runId } = await params;
  return { title: `Run ${decodeParam(runId)}` };
}

export default async function RunPage({ params, searchParams }: Props) {
  const { runId: rawId } = await params;
  const runId = decodeParam(rawId);
  const db = getDb();
  // The run lookup is awaited before anything streams, so an unknown id is a real 404;
  // the heavier scenario query streams in behind a skeleton.
  const run = await getRun(db, runId);
  if (!run) notFound();

  const state = parseTableState(await searchParams);
  const suite = wilsonInterval(run.suitePasses, run.suiteTrials, run.confidence);

  return (
    <>
      <div className="page-head">
        <nav className="crumbs" aria-label="Breadcrumb">
          <Link href="/">Runs</Link>
          <span aria-hidden="true">/</span>
          <span>{run.id}</span>
        </nav>
        <h1>{run.agentLabel}</h1>
        <RunFacts run={run} />
      </div>

      <section className="section" aria-labelledby="gate-h">
        <h2 id="gate-h">
          Gate <GateVerdict passed={run.gatePassed} />
        </h2>
        <RateWithInterval
          passes={run.suitePasses}
          trials={run.suiteTrials}
          low={suite.low}
          high={suite.high}
          gate={run.suiteMinLowerBound}
        />
        {run.gateReasons.length > 0 && (
          <ul className="reasons">
            {run.gateReasons.map((reason, i) => (
              // Reasons are plain strings and may repeat; their order never changes.
              // biome-ignore lint/suspicious/noArrayIndexKey: see above
              <li key={i}>{reason}</li>
            ))}
          </ul>
        )}
      </section>

      <Suspense fallback={<TableSkeleton title={false} />}>
        <ScenariosSection run={run} state={state} />
      </Suspense>
    </>
  );
}
