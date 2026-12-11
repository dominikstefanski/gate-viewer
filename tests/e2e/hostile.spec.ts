import { expect, test } from "@playwright/test";
import { parseJsonLossless } from "@/lib/ingest/lossless-json";
import { fixtureText } from "../support/fixtures";

/**
 * Run content is written by whoever produced the results file: the agent, the judge, the
 * scenario author. Every string below must reach the page as text. The run id also
 * carries characters that need encoding in a path segment.
 */
const SCRIPT = "<script>window.__pwned = 1</script>";
const IMG = '<img src=x onerror="window.__pwned = 1">';
const JS_URL = "javascript:window.__pwned = 1";
const RUN_ID = 'hostile <b>%41/"run"';
const V1 = "d8651e56f3ac";

type Doc = {
  run_id: string;
  agent: { label: string };
  scenarios: { id: string; description: string }[];
  trials: {
    scenario_id: string;
    trial: number;
    transcript: { type: string; text?: string; tool_calls?: { args: Record<string, unknown> }[] }[];
    tool_calls: { args: Record<string, unknown> }[];
    judge_verdict: { reason: string } | null;
  }[];
};

function hostileRun(): string {
  const doc = parseJsonLossless(fixtureText("bike-shop-v1")) as Doc;
  doc.run_id = RUN_ID;
  doc.agent.label = SCRIPT;
  for (const s of doc.scenarios) s.description = IMG;
  for (const t of doc.trials) {
    for (const e of t.transcript) {
      if (e.type === "user" || e.type === "assistant") e.text = `${IMG} ${JS_URL}`;
      for (const c of e.tool_calls ?? []) c.args.href = JS_URL;
    }
    for (const c of t.tool_calls) c.args.href = JS_URL;
    if (t.judge_verdict) t.judge_verdict.reason = SCRIPT;
  }
  return JSON.stringify(doc);
}

async function expectInert(page: import("@playwright/test").Page) {
  expect(await page.evaluate(() => (window as { __pwned?: number }).__pwned)).toBeUndefined();
  expect(await page.locator('a[href^="javascript:" i]').count()).toBe(0);
  expect(await page.locator("img[onerror]").count()).toBe(0);
}

test.describe.configure({ mode: "serial" });

test("stores a run full of markup and URLs", async ({ request }) => {
  for (const name of ["bike-shop-v1"] as const) {
    const res = await request.post("/api/runs", { data: fixtureText(name) });
    expect([200, 201]).toContain(res.status());
  }
  const res = await request.post("/api/runs", { data: hostileRun() });
  expect([200, 201]).toContain(res.status());
});

test("renders that run as text on every page", async ({ page }) => {
  page.on("dialog", () => {
    throw new Error("a dialog opened");
  });

  await page.goto("/");
  await expect(page.getByRole("link", { name: SCRIPT })).toBeVisible();
  await expectInert(page);

  const runPath = `/runs/${encodeURIComponent(RUN_ID)}`;
  await page.goto(runPath);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(SCRIPT);
  await expectInert(page);

  await page.goto(`${runPath}/scenarios/book-brake-happy/trials/0`);
  await expect(page.getByText(SCRIPT).first()).toBeVisible();
  await expect(page.getByText(JS_URL).first()).toBeVisible();
  await expectInert(page);

  const qs = new URLSearchParams({ base: V1, cand: RUN_ID }).toString();
  await page.goto(`/compare?${qs}`);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(SCRIPT);
  await expectInert(page);

  await page.goto(`/compare/book-brake-happy?${qs}`);
  await expect(page.locator("table.moves")).toContainText(JS_URL);
  await expectInert(page);
});

test("hostile URLs get a 404 or a page, never a 500", async ({ request }) => {
  const urls = [
    "/runs/%00",
    "/runs/nope",
    "/runs/nope/scenarios/x",
    `/runs/${V1}/scenarios/book-brake-happy/trials/99999999999`,
    `/runs/${V1}/scenarios/book-brake-happy/trials/1e3`,
    `/runs/${V1}/scenarios/%00/trials/0`,
    `/runs/${V1}?sort=;drop%20table%20runs&dir=sideways&show=x&q=%00`,
    "/compare?base=%00&cand=nope",
    `/compare/book-brake-happy?base=${V1}&cand=${V1}&bt=-1&ct=99999999999`,
    `/compare/%00?base=${V1}&cand=${V1}`,
    "/api/compare?base=%00&cand=nope",
  ];
  for (const url of urls) {
    const res = await request.get(url);
    expect(res.status(), url).toBeLessThan(500);
  }
});
