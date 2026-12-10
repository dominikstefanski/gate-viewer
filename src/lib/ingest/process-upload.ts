import type { Db } from "@/lib/db/client";
import { type IngestOutcome, ingestRun } from "./ingest";
import { JsonSyntaxError, parseJsonLossless } from "./lossless-json";
import { type ValidationIssue, validateResults } from "./results-schema";

export type UploadResult =
  | { kind: "invalid_json"; message: string }
  | { kind: "invalid"; errors: ValidationIssue[] }
  | (IngestOutcome & { kind: "stored"; warnings: ValidationIssue[] });

/** Parse, validate and store one results.json body. Shared by the API route and the seeder. */
export async function processUpload(db: Db, body: string): Promise<UploadResult> {
  let doc: unknown;
  try {
    doc = parseJsonLossless(body);
  } catch (err) {
    if (err instanceof JsonSyntaxError) return { kind: "invalid_json", message: err.message };
    throw err;
  }
  const validation = validateResults(doc);
  if (!validation.ok) return { kind: "invalid", errors: validation.errors };
  const outcome = await ingestRun(db, validation.run);
  return { kind: "stored", warnings: validation.warnings, ...outcome };
}
