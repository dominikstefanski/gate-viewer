import Link from "next/link";
import { ComparePicker } from "@/components/compare-picker";
import { RateWithInterval } from "@/components/interval";
import { NoRuns } from "@/components/no-runs";
import { GateVerdict } from "@/components/status";
import { getDb } from "@/lib/db/client";
import { listRuns, RUN_LIST_LIMIT } from "@/lib/db/queries/runs";
import { compareHref, formatDuration, formatTimestamp, runHref } from "@/lib/format";
import { wilsonInterval } from "@/lib/stats/wilson";

export const dynamic = "force-dynamic";

export default async function RunsPage() {
  const runs = await listRuns(getDb());

  return (
    <>
      <div className="page-head">
        <h1>Runs</h1>
        <p className="muted small">
          Newest first. Pass rate over all trials with its Wilson interval. Dashed line: suite gate.
        </p>
      </div>

      {runs.length === 0 ? (
        <NoRuns />
      ) : (
        <>
          {runs.length > 1 && (
            <div className="toolbar">
              <ComparePicker runs={runs} base={runs[1]?.id} cand={runs[0]?.id} />
            </div>
          )}
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">Agent</th>
                  <th scope="col" className="hide-narrow">
                    Started
                  </th>
                  <th scope="col" className="num">
                    Trials passed
                  </th>
                  <th scope="col">Gate</th>
                  <th scope="col" className="num hide-narrow">
                    Failing scenarios
                  </th>
                  <th scope="col" className="num hide-narrow">
                    Disputed trials
                  </th>
                  <th scope="col" className="hide-narrow">
                    <span className="visually-hidden">Compare</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r, i) => {
                  const ci = wilsonInterval(r.suitePasses, r.suiteTrials, r.confidence);
                  const previous = runs[i + 1];
                  return (
                    <tr key={r.id}>
                      <td>
                        <Link href={runHref(r.id)} className="row-title">
                          {r.agentLabel}
                        </Link>
                        <div className="row-sub">
                          <span className="id">{r.id}</span>
                          {r.judgeLabel ? ` · judge ${r.judgeLabel}` : " · no judge"}
                        </div>
                      </td>
                      <td className="hide-narrow">
                        {formatTimestamp(r.startedAt)}
                        <div className="row-sub">{formatDuration(r.startedAt, r.finishedAt)}</div>
                      </td>
                      <td className="num">
                        <RateWithInterval
                          passes={r.suitePasses}
                          trials={r.suiteTrials}
                          low={ci.low}
                          high={ci.high}
                          gate={r.suiteMinLowerBound}
                        />
                      </td>
                      <td>
                        <GateVerdict passed={r.gatePassed} />
                      </td>
                      <td className="num hide-narrow">
                        {r.failedScenarios} of {r.scenarioCount}
                      </td>
                      <td className="num hide-narrow">{r.disputedTrials}</td>
                      <td className="hide-narrow">
                        {previous && (
                          <Link href={compareHref(previous.id, r.id)} className="small">
                            vs previous
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {runs.length === RUN_LIST_LIMIT && (
            <p className="note">
              Showing the newest {RUN_LIST_LIMIT} runs. Older ones open by URL.
            </p>
          )}
        </>
      )}
    </>
  );
}
