import { mkdirSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

/**
 * Captures pages of a running instance (default http://localhost:3000) loaded with the
 * fixture runs. Usage: tsx scripts/screenshots.ts [baseUrl] [outDir] [--all]
 * Without --all it writes only the README images into docs/.
 */
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const all = process.argv.includes("--all");
const baseUrl = args[0] ?? "http://localhost:3000";
const outDir = args[1] ?? "docs";
mkdirSync(outDir, { recursive: true });

const V1 = "d8651e56f3ac";
const V2 = "d3657d88b22f";

const allPages = [
  { name: "runs", path: "/" },
  { name: "run-detail", path: `/runs/${V2}` },
  { name: "trial", path: `/runs/${V2}/scenarios/book-brake-happy/trials/0` },
  { name: "compare", path: `/compare?base=${V1}&cand=${V2}` },
  { name: "compare-scenario", path: `/compare/book-brake-happy?base=${V1}&cand=${V2}` },
  { name: "upload", path: "/upload" },
];

// The README uses three: the comparison, the side-by-side, and one trial.
const readme = new Set(["compare", "compare-scenario", "trial"]);
const pages = all ? allPages : allPages.filter((p) => readme.has(p.name));

const browser = await chromium.launch();
const variants = all
  ? [
      { suffix: "desktop-light", width: 1440, height: 900, scheme: "light" as const },
      { suffix: "desktop-dark", width: 1440, height: 900, scheme: "dark" as const },
      { suffix: "mobile-light", width: 390, height: 844, scheme: "light" as const },
      { suffix: "mobile-dark", width: 390, height: 844, scheme: "dark" as const },
    ]
  : [{ suffix: "", width: 1440, height: 900, scheme: "light" as const }];

for (const v of variants) {
  const context = await browser.newContext({
    viewport: { width: v.width, height: v.height },
    colorScheme: v.scheme,
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  for (const p of pages) {
    await page.goto(baseUrl + p.path, { waitUntil: "networkidle" });
    const file = path.join(outDir, `${p.name}${v.suffix ? `-${v.suffix}` : ""}.png`);
    await page.screenshot({ path: file, fullPage: all });
    console.log(file);
  }
  await context.close();
}
await browser.close();
