# gate-viewer

A web app for reading and comparing evaluation runs written by
agent-gate, an eval framework for tool-calling LLM agents. agent-gate
writes one `results.json` per run: every scenario, every trial, the full transcript, the
code assertions, the LLM judge's verdict and a release-gate decision based on Wilson
intervals. That file answers "did this run pass?". gate-viewer stores runs in Postgres and
answers the next question, "what changed between the last release and this candidate, and
at which tool call did the agent start doing something different?". Runs arrive by upload
in the browser or by `curl` from CI.

![Comparing v1 and v2 of the demo agent: seven scenarios regressed](docs/compare.png)

![Side by side: a passing v1 trial and a failing v2 trial, with the first differing tool call marked](docs/compare-scenario.png)

![A trial transcript with the failed call-order assertion next to the call it concerns](docs/trial.png)

The screenshots show the three demo runs from agent-gate's `make demo` (a fictional bike
repair shop's appointment desk, synthetic data), loaded as fixtures.

## Quickstart

Needs Node 22+, pnpm 10 and Docker.

```bash
git clone <this repo> gate-viewer && cd gate-viewer
pnpm install
cp .env.example .env
pnpm dev:seed        # starts Postgres on 127.0.0.1:55433, migrates, loads 3 runs, runs next dev
```

Open http://localhost:3000. `pnpm db:down` stops the database and deletes its volume.

Push a run from CI:

```bash
curl --fail-with-body --data-binary @out/results.json http://localhost:3000/api/runs
# 201 created, 200 already stored (same content), 409 run_id exists with different content,
# 422 schema errors (listed with JSON paths), 400 not JSON, 413 over 50 MB
```

`GET /api/compare?base=<run_id>&cand=<run_id>` returns the comparison as JSON.

## What it does

- **Run list**: agent label, start time, pooled pass rate with its Wilson interval drawn
  to scale against the suite gate line, gate result, failing scenarios, disputed trials,
  and a "vs previous" link.
- **Run detail**: one row per scenario with a mark per trial (filled pass, hollow fail,
  half-filled disputed, dashed judge error; each a link), passes with interval, gate
  result, and a count of trials where the code assertions and the judge disagree, split by
  direction. Sorted gate failures first by default; sortable and filterable.
- **Trial**: the transcript printed like an annotated game score. Turn numbers sit in the
  gutter with each event's transcript index (the number judges cite), tool calls and their
  results are indented side lines with collapsible JSON, and each failed assertion is placed
  next to the call it concerns with an expected-vs-actual table. The judge's verdict, its
  reason and the event it cites are marked.
- **Compare**: every scenario in either run is classified as regressed, fixed, still
  failing, added, removed or still passing. A regressed scenario links to a side-by-side
  of a passing base trial and a failing candidate trial: a step-by-step table of tool calls
  with the first difference marked, and both transcripts set on one grid, a row per turn.
- Every view is a URL. Table sort and filter, the compared runs and the chosen trials all
  live in the query string; the scenario table works through links and a GET form without
  client-side JavaScript.

## Architecture

```mermaid
flowchart LR
    CI["CI job: curl --data-binary"] --> API
    UI["Upload page (client component)"] --> API
    API["POST /api/runs<br/>lossless JSON parse<br/>zod schema + cross-record checks"] --> TX["one transaction<br/>insert or detect duplicate / conflict"]
    TX --> PG[("PostgreSQL 17<br/>Drizzle migrations")]
    PG --> RSC["React Server Components<br/>run list, run detail, trial, compare"]
    PG --> CMP["compare query<br/>FULL JOIN + LATERAL, one statement"]
    CMP --> RSC
    CMP --> JAPI["GET /api/compare"]
    RSC --> B["Browser: HTML first;<br/>client JS only for upload, nav state, theme"]
```

Code layout:

| path                                           | what                                                                                           |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `src/lib/ingest/`                              | lossless JSON parse, zod schema, transactional idempotent ingest                               |
| `src/lib/db/`                                  | Drizzle schema, client, migration runner, queries (`queries/compare.ts` holds the compare SQL) |
| `src/lib/compare/classify.ts`                  | the classification spec the SQL is tested against                                              |
| `src/lib/transcript/`                          | first difference, assertion anchoring, expected-vs-actual diff                                 |
| `src/lib/stats/wilson.ts`                      | Wilson interval, same algorithm as agent-gate                                                  |
| `src/app/`                                     | pages (server components) and the two API routes                                               |
| `drizzle/`                                     | generated SQL migrations, committed                                                            |
| `tests/unit`, `tests/integration`, `tests/e2e` | vitest, vitest against Postgres, Playwright                                                    |

## Data model

```mermaid
erDiagram
    runs ||--o{ scenarios : has
    scenarios ||--o{ trials : has
    trials ||--o{ tool_calls : made
    trials ||--o{ assertion_results : checked_by
    trials ||--o| judge_verdicts : graded_by

    runs {
        text id PK "agent-gate run_id"
        text content_hash "sha256 of canonical JSON"
        text agent_label
        timestamptz started_at
        numeric base_seed "numeric(20,0)"
        float confidence
        disagreement_policy on_disagreement
        bool gate_passed
        int suite_passes
        jsonb metadata
    }
    scenarios {
        text run_id PK
        text scenario_id PK
        int trials
        int passes
        bool gate_passed
        json expect
    }
    trials {
        bigint id PK
        text run_id FK
        text scenario_id FK
        int trial_index
        numeric seed "numeric(20,0)"
        trial_status status
        bool counts_as_pass "derived at ingest"
        json transcript
        json final_state
    }
    tool_calls {
        bigint trial_id PK
        int call_index PK
        int turn
        text name
        jsonb args
        json result
    }
    assertion_results {
        bigint trial_id PK
        int position PK
        assertion_kind kind
        bool passed
        json expected
        json actual
    }
    judge_verdicts {
        bigint trial_id PK
        bool passed "null on judge error"
        text reason
        int cited_turn
    }
```

Indexes beyond the primary keys: `runs (started_at desc, ingested_at desc)` for the list,
`trials (run_id, scenario_id, counts_as_pass, trial_index)` for "first passing / failing
trial of scenario S", and partial indexes on disputed trials and failed assertions.

## How comparison works

A scenario passes when it passed its own run's per-scenario gate (Wilson lower bound at or
above `min_lower_bound`), so the viewer's verdict is the one agent-gate made in CI rather
than a new rule.

| base   | candidate | class         |
| ------ | --------- | ------------- |
| pass   | fail      | regressed     |
| fail   | pass      | fixed         |
| fail   | fail      | still failing |
| pass   | pass      | still passing |
| absent | any       | added         |
| any    | absent    | removed       |

The comparison is one SQL statement (`src/lib/db/queries/compare.ts`):

1. `FULL OUTER JOIN` of the two runs' scenarios on `scenario_id`, so a scenario on only
   one side survives as added or removed, and a `CASE` assigns the class.
2. For regressed rows, two `LATERAL` subqueries pick the lowest-numbered passing base trial
   and failing candidate trial (index seek plus `LIMIT 1`).
3. A third `LATERAL` `FULL JOIN`s those two trials' tool calls on `call_index` and keeps
   the lowest index where the name, the jsonb arguments or the turn differ.
   `IS DISTINCT FROM` makes "one side stopped calling tools" a difference too, and jsonb
   equality ignores key order.

The turn is part of a call's identity on purpose. Comparing v1 with v3 first reported
"same tool calls" for every regression: v3 makes the identical booking call one turn early,
without waiting for the customer to say yes. Same call, wrong moment.

`classifyScenario()` and `firstDifference()` in TypeScript are the specification. The
integration tests run the SQL on all nine ordered pairs of the three fixtures (each run
against itself too) and require identical answers, and the e2e test derives the expected regressions from the fixture files with the TypeScript
version, independent of the database.

## Measured

On an Apple M3 (16 GB), Node 23.9, Postgres 17.12 in Docker, with `pnpm bench`
(`scripts/bench.ts`). The synthetic runs repeat each demo scenario 10 times and each trial
4 times (250 scenarios x 20 trials = 5,000 trials, 16.8 MB of JSON per run) and recompute
every summary so they validate. Numbers moved by about 30% between runs on this laptop;
these are from the last run, raw output in `docs/bench-results.txt`.

| measurement                                                       | median |
| ----------------------------------------------------------------- | ------ |
| ingest one demo run (125 trials, 0.9 MB): parse, validate, insert | 131 ms |
| ingest one synthetic run (5,000 trials, 16.8 MB)                  | 4.8 s  |
| compare v1 with v2 (25 scenarios), round trip from Node           | 2.0 ms |
| compare the two synthetic runs (250 scenarios), round trip        | 4.2 ms |
| same, `EXPLAIN ANALYZE` execution time                            | 2.5 ms |

Where the synthetic ingest time goes, measured separately for 5,000 trials: about 0.46 s in
the lossless JSON parse (the source-text reviver is slower than plain `JSON.parse`), 0.2 s
in the two zod passes, 0.3 s hashing the canonical JSON, and the rest in inserts of 1,000
rows per statement. `COPY` would be the next step if large runs mattered.

`EXPLAIN ANALYZE` changed the query once. The first version filtered the trial lookups with
`ON j.cls = 'regressed'`; the plan showed both index scans running for all 250 scenarios
and the result being thrown away afterwards (execution 9.2 ms). Moving the test inside the
subquery turns it into a one-time filter that skips the scan (3.1 ms in that run). Full
plan: [`docs/explain-compare-synthetic.txt`](docs/explain-compare-synthetic.txt).

## Testing

```bash
pnpm lint && pnpm typecheck
pnpm test               # 74 unit tests: schema, Wilson, classification, first difference, diffs
pnpm test:integration   # 39 tests against real Postgres (creates gate_viewer_test)
pnpm test:e2e           # Playwright: production build, seeds 3 runs via the API, checks compare
docker build -t gate-viewer .
```

Tests that earned their place:

- Wilson intervals are checked against every number agent-gate wrote into the fixtures,
  to 1e-12.
- An integration test loads a copy of a run that went through `JSON.parse`; its 64-bit
  seeds get rounded, so the content hash differs and ingest reports a conflict instead of
  calling it a re-upload.
- The e2e test runs at desktop and Pixel 7 sizes. The phone run caught the compare picker
  overflowing the viewport.
- A query test caught Drizzle rendering an outer column unqualified inside a correlated
  subquery, where it silently bound to the inner table's column.

CI (`.github/workflows/ci.yml`) runs lint, typecheck and unit tests, then integration and
e2e against a Postgres service container, and builds the Docker image.

## Design notes

- **Drizzle over Prisma.** The interesting query is hand-written SQL with a full outer
  join and lateral subqueries; Drizzle's `sql` template keeps it as SQL with bound
  parameters while the simple queries stay typed. Migrations are plain SQL files generated
  from the TypeScript schema and committed, so a reviewer reads exactly what runs.
  `drizzle-kit` is a dev dependency only; the app applies migrations with the runtime
  migrator (on start in Docker, `pnpm db:migrate` locally).
- **What is normalised.** Anything the app filters, joins, aggregates or compares gets
  columns: scenarios, trials, tool calls, assertions, verdicts. Documents that are only
  rendered whole (the transcript, final state, a scenario's `expect` block, tool results)
  are `json`, not `jsonb`: jsonb reorders object keys, and transcripts should show
  arguments in the order the agent wrote them. Tool-call arguments are `jsonb` because the
  compare query tests them for equality.
- **`counts_as_pass` is stored.** It depends on the trial status and the run's
  disagreement policy, so it is computed once at ingest and every query uses a boolean.
  Ingest also recounts each scenario's passes from its trials and rejects files that
  disagree with their own summary.
- **Idempotency.** The run id is the key; the content hash is SHA-256 of the validated
  document with sorted keys. Same id and hash is a no-op (200), same id and different hash
  is a 409. Everything is one transaction, and concurrent uploads of the same run serialise
  on the primary key (tested with three parallel uploads).
- **Seeds are `numeric(20,0)`.** agent-gate writes unsigned 64-bit seeds such as
  11038102439724731852, which overflow `bigint` and are rounded by `JSON.parse`. The parser
  uses the reviver's source-text argument (Node 21+) to keep them as exact digit strings.
- **Server and client components.** Every page is a server component that queries
  Postgres directly; there is no internal REST layer for the UI. Client components are
  limited to the upload form, the nav (which needs the current path) and the theme toggle.
  The run lookup is awaited before anything streams so an unknown id is a real 404; the
  scenario table and comparison stream behind a skeleton.
- **URL state.** Pages read `searchParams`, parse them through one function with defaults
  for anything unknown, and build links with a function that omits defaults. Sorting and
  filtering are links and a GET form, so they work before hydration and every state can be
  pasted into a PR comment.
- **Look.** A dense tool, styled like a printed score: paper and ink, hairline rules,
  numbered moves, commentary in the margin. Color is for status (pass, fail, disputed) and
  for things you can click, and status is always paired with a word or a shape. Light and
  dark follow the system, with a cookie override so the server renders the right theme.
  Tokens are recorded in `DESIGN.md`.

## Limitations

- No authentication or authorisation. Anyone who can reach the server can upload runs.
  It is meant for a laptop or an internal network, not the public internet.
- No deletion or retention: runs accumulate until the database is reset.
- Comparison is by scenario id. A renamed scenario shows up as removed plus added.
- "First difference" pairs calls by position. After the first divergence the remaining rows
  are shown but no longer meaningfully paired; there is no edit-distance alignment.
- Matcher regexes in expected arguments (`$regex`) are evaluated with JavaScript regular
  expressions; agent-gate uses Python's `re`. Common syntax behaves the same, but exotic
  patterns may not.
- The upload limit is 50 MB and the whole body is held in memory; ingest of a 5,000-trial
  run takes seconds, not milliseconds.
- The UI uses the platform's system fonts.
- Only results schema 1.x is accepted. Unknown fields are ignored and reported as warnings.

## Notes on agent-gate's results format

Places where reading the format took more than the docs:

- The JSON Schema closes every object (`additionalProperties: false`) while the docs
  promise that new optional fields keep the major version. A strict reader would reject the
  first 1.1 file, so gate-viewer validates leniently and reports unknown keys as warnings.
- Assertion records do not say which tool call they concern. `actual` is `null`, a list of
  call names, the offending arguments or a call sequence depending on `kind`, and the call
  number only appears in the human-readable `message`. gate-viewer re-derives the anchor
  from `expected` and the trial's calls instead of parsing the message.
- `tool_calls[].index` is 0-based while messages number calls from 1 ("matched call #1");
  the UI numbers from 1 to match the messages.
- The rule for which trials count toward `passes` (a `judge_error` never does; disputes
  follow `on_disagreement`) is in agent-gate's source, not its docs.
- Seeds exceed both JavaScript's safe integer range and Postgres `bigint`.
- All three demo runs share the same `started_at` to the second, so the run list breaks
  ties by ingestion time.

## License

MIT, see [LICENSE](LICENSE).
