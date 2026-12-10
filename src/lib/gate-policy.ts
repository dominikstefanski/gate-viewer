export const TRIAL_STATUSES = ["pass", "fail", "disputed", "judge_error"] as const;
export type TrialStatus = (typeof TRIAL_STATUSES)[number];

export const DISAGREEMENTS = ["code_pass_judge_fail", "code_fail_judge_pass"] as const;
export type Disagreement = (typeof DISAGREEMENTS)[number];

export const DISAGREEMENT_POLICIES = ["fail", "code", "judge"] as const;
export type DisagreementPolicy = (typeof DISAGREEMENT_POLICIES)[number];

/**
 * Whether a trial counts toward the pass rate. Mirrors agent-gate's gate.counts_as_pass;
 * the results-schema doc only says "passes counts trials that count as passing under the
 * disagreement policy", so the exact rule (a judge_error never counts) comes from the
 * agent-gate source. Ingest re-derives scenario pass counts with this and rejects files
 * where they disagree with the reported summary.
 */
export function countsAsPass(
  status: TrialStatus,
  disagreement: Disagreement | null,
  policy: DisagreementPolicy,
): boolean {
  if (status === "pass") return true;
  if (status !== "disputed") return false;
  if (policy === "code") return disagreement === "code_pass_judge_fail";
  if (policy === "judge") return disagreement === "code_fail_judge_pass";
  return false;
}
