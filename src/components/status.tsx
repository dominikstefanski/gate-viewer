import Link from "next/link";
import type { TrialStub } from "@/lib/db/queries/runs";
import { trialHref } from "@/lib/format";

const STATUS_TEXT: Record<TrialStub["status"], string> = {
  pass: "pass",
  fail: "fail",
  disputed: "disputed",
  judge_error: "judge error",
};

const DISAGREEMENT_TEXT: Record<string, string> = {
  code_fail_judge_pass: "code failed, judge passed",
  code_pass_judge_fail: "code passed, judge failed",
};

export function statusText(status: TrialStub["status"], disagreement?: string | null): string {
  const base = STATUS_TEXT[status];
  return disagreement ? `${base}: ${DISAGREEMENT_TEXT[disagreement] ?? disagreement}` : base;
}

export function TrialStatus({
  status,
  disagreement,
}: {
  status: TrialStub["status"];
  disagreement?: string | null;
}) {
  const tone =
    status === "pass"
      ? "pass"
      : status === "fail"
        ? "fail"
        : status === "disputed"
          ? "disputed"
          : "neutral";
  return (
    <span className={`verdict verdict--${tone}`}>
      <span className={`mark mark--${status}`} aria-hidden="true" />{" "}
      {statusText(status, disagreement)}
    </span>
  );
}

export function GateVerdict({ passed }: { passed: boolean }) {
  return (
    <span className={`verdict verdict--${passed ? "pass" : "fail"}`}>
      {passed ? "passed" : "failed"}
    </span>
  );
}

/** One mark per trial, each a link to that trial. */
export function TrialMarks({
  runId,
  scenarioId,
  statuses,
  current,
}: {
  runId: string;
  scenarioId: string;
  statuses: TrialStub["status"][];
  current?: number;
}) {
  return (
    <span className="marks">
      {statuses.map((status, i) => (
        <Link
          // Trial indices are stable per scenario, so the index is the identity.
          // biome-ignore lint/suspicious/noArrayIndexKey: see above
          key={i}
          href={trialHref(runId, scenarioId, i)}
          className={`mark mark--${status}`}
          aria-label={`Trial ${i}: ${STATUS_TEXT[status]}`}
          title={`Trial ${i}: ${STATUS_TEXT[status]}`}
          aria-current={current === i ? "page" : undefined}
        />
      ))}
    </span>
  );
}
