import { notFound, redirect } from "next/navigation";
import { getDb } from "@/lib/db/client";
import { listScenarios } from "@/lib/db/queries/runs";
import { decodeParam, trialHref } from "@/lib/format";

export const dynamic = "force-dynamic";

/** A scenario URL opens its first failing trial, or trial 0 when everything passed. */
export default async function ScenarioPage({
  params,
}: {
  params: Promise<{ runId: string; scenarioId: string }>;
}) {
  const p = await params;
  const runId = decodeParam(p.runId);
  const scenarioId = decodeParam(p.scenarioId);
  const scenario = (await listScenarios(getDb(), runId)).find((s) => s.scenarioId === scenarioId);
  if (!scenario) notFound();
  redirect(trialHref(runId, scenarioId, scenario.firstFailingTrial ?? 0));
}
