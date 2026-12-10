import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { RateWithInterval } from "@/components/interval";
import { RunFacts } from "@/components/run-facts";
import { GateVerdict, TrialMarks } from "@/components/status";
import { TableSkeleton } from "@/components/table-skeleton";
import { getDb } from "@/lib/db/client";
import { getRun, listScenarios, type RunSummary } from "@/lib/db/queries/runs";
import { decodeParam, runHref, trialHref } from "@/lib/format";
import {
  buildScenarioView,
  DEFAULT_STATE,
  parseTableState,
  type Sort,
  type TableState,
  tableHref,
} from "@/lib/scenario-table";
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

function SortHeader({
  label,
  sort,
  state,
  base,
  className,
}: {
  label: string;
  sort: Sort;
  state: TableState;
  base: string;
  className?: string;
}) {
  const active = state.sort === sort;
  const nextDir = active && state.dir === "asc" ? "desc" : "asc";
  return (
    <th
      scope="col"
      className={className}
      aria-sort={active ? (state.dir === "asc" ? "ascending" : "descending") : undefined}
    >
      <Link href={tableHref(base, { ...state, sort, dir: nextDir })} scroll={false}>
        {label}
        <svg className="sort-arrow" viewBox="0 0 10 10" aria-hidden="true">
          {active && (
            <path d={state.dir === "asc" ? "M5 2 9 8H1z" : "M5 8 1 2h8z"} fill="currentColor" />
          )}
        </svg>
      </Link>
    </th>
  );
}

async function ScenariosSection({ run, state }: { run: RunSummary; state: TableState }) {
  const rows = await listScenarios(getDb(), run.id);
  const base = runHref(run.id);
  const view = buildScenarioView(rows, run.confidence, state);
  const counts = {
    all: rows.length,
    failing: rows.filter((r) => !r.gatePassed).length,
    disputed: rows.filter((r) => r.disputed > 0).length,
  };

  return (
    <section className="section" aria-labelledby="scenarios-h">
      <h2 id="scenarios-h">Scenarios</h2>
      <div className="toolbar">
        <nav className="segmented" aria-label="Filter scenarios">
          {(["all", "failing", "disputed"] as const).map((show) => (
            <Link
              key={show}
              href={tableHref(base, { ...state, show })}
              aria-current={state.show === show ? "true" : undefined}
              scroll={false}
            >
              {show === "all" ? "All" : show === "failing" ? "Failing gate" : "Code ≠ judge"}{" "}
              {counts[show]}
            </Link>
          ))}
        </nav>
        <form action={base} method="get" className="inline-form">
          {state.show !== DEFAULT_STATE.show && (
            <input type="hidden" name="show" value={state.show} />
          )}
          {state.sort !== DEFAULT_STATE.sort && (
            <input type="hidden" name="sort" value={state.sort} />
          )}
          {state.dir !== DEFAULT_STATE.dir && <input type="hidden" name="dir" value={state.dir} />}
          <label className="visually-hidden" htmlFor="q">
            Filter by scenario id or description
          </label>
          <input
            id="q"
            type="search"
            name="q"
            defaultValue={state.q}
            placeholder="Filter scenarios"
          />
          <button type="submit" className="button button--quiet">
            Filter
          </button>
        </form>
      </div>

      {view.length === 0 ? (
        <p className="note">
          No scenarios match this filter. <Link href={base}>Show all {rows.length}</Link>
        </p>
      ) : (
        <div className="table-wrap">
          <table className="data scenarios-table">
            <caption className="visually-hidden">
              Scenarios, sorted by {state.sort} {state.dir === "asc" ? "ascending" : "descending"}
            </caption>
            <thead>
              <tr>
                <SortHeader label="Scenario" sort="id" state={state} base={base} />
                <th scope="col">Trials</th>
                <SortHeader label="Passed" sort="low" state={state} base={base} className="num" />
                <SortHeader label="Gate" sort="failures" state={state} base={base} />
                <SortHeader
                  label="Code ≠ judge"
                  sort="disputed"
                  state={state}
                  base={base}
                  className="hide-narrow"
                />
              </tr>
            </thead>
            <tbody>
              {view.map((s) => (
                <tr key={s.scenarioId}>
                  <td>
                    <Link
                      href={trialHref(run.id, s.scenarioId, s.firstFailingTrial ?? 0)}
                      className="row-title"
                    >
                      {s.scenarioId}
                    </Link>
                    <div className="row-sub">{s.description}</div>
                  </td>
                  <td>
                    <TrialMarks
                      runId={run.id}
                      scenarioId={s.scenarioId}
                      statuses={s.trialStatuses}
                    />
                  </td>
                  <td className="num">
                    <RateWithInterval
                      passes={s.passes}
                      trials={s.trials}
                      low={s.interval.low}
                      high={s.interval.high}
                      gate={run.minLowerBound}
                    />
                  </td>
                  <td>
                    <GateVerdict passed={s.gatePassed} />
                  </td>
                  <td className="hide-narrow small">
                    {s.codeFailJudgePass > 0 && (
                      <div className="verdict verdict--disputed">
                        {s.codeFailJudgePass} code fail, judge pass
                      </div>
                    )}
                    {s.codePassJudgeFail > 0 && (
                      <div className="verdict verdict--disputed">
                        {s.codePassJudgeFail} code pass, judge fail
                      </div>
                    )}
                    {s.judgeErrors > 0 && <div className="muted">{s.judgeErrors} judge errors</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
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
            {run.gateReasons.map((reason) => (
              <li key={reason}>{reason}</li>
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
