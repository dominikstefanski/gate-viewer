import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { createDb } from "../src/lib/db/client";
import { processUpload } from "../src/lib/ingest/process-upload";

// Loads every fixture run, oldest version first, so the run list shows v3 on top.
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set; copy .env.example to .env");
  process.exit(1);
}

const dir = path.join(process.cwd(), "fixtures", "runs");
const files = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .sort();

const { db, client } = createDb(url, { max: 1 });
try {
  for (const file of files) {
    const started = performance.now();
    const result = await processUpload(db, readFileSync(path.join(dir, file), "utf8"));
    const ms = (performance.now() - started).toFixed(0);
    if (result.kind !== "stored") {
      console.error(`${file}: rejected`, JSON.stringify(result, null, 2));
      process.exitCode = 1;
      continue;
    }
    console.log(`${file}: ${result.status} run ${result.runId} (${ms} ms)`);
  }
} finally {
  await client.end();
}
