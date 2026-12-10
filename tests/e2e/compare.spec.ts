import { expect, test } from "@playwright/test";
import { classifyRuns } from "@/lib/compare/classify";
import { parseJsonLossless } from "@/lib/ingest/lossless-json";
import { resultsSchema } from "@/lib/ingest/results-schema";
import { type FixtureName, fixtureText } from "../support/fixtures";

const FIXTURES: FixtureName[] = ["bike-shop-v1", "bike-shop-v2", "bike-shop-v3"];

function load(name: FixtureName) {
  return resultsSchema.parse(parseJsonLossless(fixtureText(name)));
}

/** What the fixture files themselves say should regress, independent of the database. */
function expectedRegressions(base: FixtureName, cand: FixtureName): string[] {
  const gates = (n: FixtureName) =>
    load(n).scenarios.map((s) => ({ id: s.id, gatePassed: s.summary.gate_passed }));
  return classifyRuns(gates(base), gates(cand))
    .filter((c) => c.cls === "regressed")
    .map((c) => c.id);
}

test.describe.configure({ mode: "serial" });

test("seeds three runs through the API, idempotently", async ({ request }) => {
  for (const name of FIXTURES) {
    const res = await request.post("/api/runs", {
      data: fixtureText(name),
      headers: { "content-type": "application/json" },
    });
    expect([200, 201]).toContain(res.status());
    expect((await res.json()).run_id).toBe(load(name).run_id);
  }
  // Posting again is a no-op.
  const again = await request.post("/api/runs", { data: fixtureText("bike-shop-v1") });
  expect(again.status()).toBe(200);
  expect((await again.json()).status).toBe("unchanged");

  const bad = await request.post("/api/runs", { data: JSON.stringify({ schema_version: "1.0" }) });
  expect(bad.status()).toBe(422);
  expect((await bad.json()).issues.length).toBeGreaterThan(0);
});

for (const [base, cand] of [
  ["bike-shop-v1", "bike-shop-v2"],
  ["bike-shop-v1", "bike-shop-v3"],
] as const) {
  test(`compare ${base} -> ${cand} lists exactly the regressions the fixtures imply`, async ({
    page,
  }) => {
    const expected = expectedRegressions(base, cand);
    expect(expected.length).toBeGreaterThan(0);

    await page.goto("/");
    await page.getByLabel("Base").selectOption(load(base).run_id);
    await page.getByLabel("Candidate").selectOption(load(cand).run_id);
    await page.getByRole("button", { name: "Compare" }).first().click();
    await expect(page).toHaveURL(new RegExp(`base=${load(base).run_id}&cand=${load(cand).run_id}`));

    const section = page.locator('section[data-class="regressed"]');
    const shown = await section.locator("tbody tr td:first-child a").allTextContents();
    expect(shown).toEqual(expected);

    // The page state is in the URL: reloading it shows the same thing.
    await page.reload();
    await expect(section.locator("tbody tr")).toHaveCount(expected.length);
  });
}

test("a regressed scenario opens a side-by-side with the first difference marked", async ({
  page,
}) => {
  const v1 = load("bike-shop-v1").run_id;
  const v2 = load("bike-shop-v2").run_id;
  await page.goto(`/compare?base=${v1}&cand=${v2}`);
  await page
    .locator('section[data-class="regressed"] tr', { hasText: "book-brake-happy" })
    .getByRole("link", { name: /call #2/ })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("book-brake-happy");
  const divergent = page.locator("table.moves tr.is-divergent");
  await expect(divergent).toHaveCount(1);
  await expect(divergent).toContainText("check_availability");
  await expect(divergent).toContainText("book_appointment");
});
