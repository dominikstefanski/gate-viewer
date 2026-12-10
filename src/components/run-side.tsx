import Link from "next/link";
import type { RunSummary } from "@/lib/db/queries/runs";
import { formatTimestamp, runHref } from "@/lib/format";
import { wilsonInterval } from "@/lib/stats/wilson";
import { RateWithInterval } from "./interval";
import { GateVerdict } from "./status";

/** One side of a comparison header. */
export function RunSide({ label, run }: { label: string; run: RunSummary }) {
  const ci = wilsonInterval(run.suitePasses, run.suiteTrials, run.confidence);
  return (
    <div className="vs__side">
      <span className="side-label">{label}</span>
      <Link href={runHref(run.id)} className="row-title">
        {run.agentLabel}
      </Link>
      <span className="small muted">
        <span className="id">{run.id}</span> · {formatTimestamp(run.startedAt)}
      </span>
      <span>
        <RateWithInterval
          passes={run.suitePasses}
          trials={run.suiteTrials}
          low={ci.low}
          high={ci.high}
          gate={run.suiteMinLowerBound}
        />
      </span>
      <span className="small">
        Gate <GateVerdict passed={run.gatePassed} />, {run.failedScenarios} of {run.scenarioCount}{" "}
        scenarios failing
      </span>
    </div>
  );
}
