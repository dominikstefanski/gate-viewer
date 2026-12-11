# gate-viewer

[![CI](https://github.com/dominikstefanski/gate-viewer/actions/workflows/ci.yml/badge.svg)](https://github.com/dominikstefanski/gate-viewer/actions/workflows/ci.yml)

A web app for reading and comparing evaluation runs from
[agent-gate](https://github.com/dominikstefanski/agent-gate), an eval framework
for tool-calling LLM agents. agent-gate writes one `results.json` per run with
every trial's transcript, the code assertions, the LLM judge's verdict, and a
release-gate decision based on Wilson intervals. That tells you whether a run
passed. I wanted to see what changed between the last release and a candidate,
and at which tool call the agent started doing something different. Runs arrive
by browser upload or by `curl` from CI and are stored in Postgres. It is a
personal project.

![Comparing v1 and v2 of the demo agent: seven scenarios regressed](docs/compare.png)

## Quickstart

Needs Node 22+, pnpm 10 and Docker.

```bash
git clone https://github.com/dominikstefanski/gate-viewer.git && cd gate-viewer
pnpm install
cp .env.example .env
pnpm dev:seed        # starts Postgres on 127.0.0.1:55433, migrates, loads 3 runs, runs next dev
```

Open http://localhost:3000. `pnpm db:down` stops the database and deletes its
volume. To push a run from CI:

```bash
curl --fail-with-body --data-binary @out/results.json http://localhost:3000/api/runs
# 201 created, 200 already stored (same content), 409 run_id exists with different content,
# 422 schema errors (listed with JSON paths), 400 not JSON, 413 over 50 MB
```

`GET /api/compare?base=<run_id>&cand=<run_id>` returns the comparison as JSON.

## What it does

![Side by side: a passing v1 trial and a failing v2 trial, with the first differing tool call marked](docs/compare-scenario.png)

![A trial transcript with the failed call-order assertion next to the call it concerns](docs/trial.png)

The screenshots use the three synthetic demo runs from agent-gate's
`make demo`, an appointment desk for a made-up bike repair shop.

The run list shows each run's pooled pass rate with its Wilson interval drawn
against the suite gate. A run page has one row per scenario and a mark per
trial (filled for pass, hollow for fail, half-filled for disputed, dashed for
a judge error). A trial page prints the transcript with tool calls indented
under their turn and each failed assertion next to the call it concerns.

Compare classifies every scenario in either run (table below). A regressed
scenario links to a passing base trial next to a failing candidate trial, with
the first differing tool call marked and both transcripts aligned by turn.

Table state, the compared runs and the chosen trials live in the URL, and the
scenario table works without client-side JavaScript.

## Architecture

```mermaid
flowchart LR
    CI["CI: curl"] --> API
    UI["Upload page"] --> API
    API["POST /api/runs<br/>parse + validate"] --> TX["one transaction"]
    TX --> PG[("PostgreSQL 17")]
    PG --> RSC["server components"]
    PG --> CMP["compare query"]
    CMP --> RSC
    CMP --> JAPI["GET /api/compare"]
    RSC --> B["browser"]
```

Pages are server components that query Postgres directly. Client components
are limited to the upload form, the nav and the theme toggle. Ingest lives in
`src/lib/ingest/`, the compare SQL in `src/lib/db/queries/compare.ts`, and
Drizzle migrations are committed as SQL in `drizzle/`.

Tables are `runs`, `scenarios`, `trials`, `tool_calls`, `assertion_results`
and `judge_verdicts`. Transcripts and tool results are stored as `json`
because `jsonb` reorders object keys, and tool-call arguments as `jsonb`
because the compare query tests them for equality. Seeds are `numeric(20,0)`.
agent-gate writes unsigned 64-bit seeds that overflow `bigint` and get rounded
by `JSON.parse`, so the parser keeps the exact digits using the reviver's
source-text argument (Node 21+). The run id is the primary key, and a SHA-256
of the canonical document decides between 200 (same content) and 409.

## How comparison works

A scenario counts as passing when it passed its own run's per-scenario gate
(Wilson lower bound at or above `min_lower_bound`), which is the verdict
agent-gate already made in CI.

| base   | candidate | class         |
| ------ | --------- | ------------- |
| pass   | fail      | regressed     |
| fail   | pass      | fixed         |
| fail   | fail      | still failing |
| pass   | pass      | still passing |
| absent | any       | added         |
| any    | absent    | removed       |

The comparison is one SQL statement. A `FULL OUTER JOIN` on `scenario_id`
keeps scenarios that exist in only one run, and a `CASE` assigns the class.
For regressed rows, two `LATERAL` subqueries pick the lowest-numbered passing
base trial and failing candidate trial. A third full-joins those trials' tool
calls on `call_index` and returns the lowest index where the name, the jsonb
arguments or the turn differ.

The turn is in there because comparing v1 with v3 first reported "same tool
calls" for every regression. v3 makes the same booking call one turn early,
without waiting for the customer to say yes.

`classifyScenario()` and `firstDifference()` in TypeScript are the spec. The
integration tests run the SQL on all nine ordered pairs of the three fixtures
(each run against itself too) and on edited runs for cases the fixtures lack
(differing trial counts, empty call lists, a regression with no failing
trial), and require identical answers. The e2e test derives the expected
regressions from the fixture files with the TypeScript version, independent of
the database.

## Measured

On an Apple M3 (16 GB), Node 23.9, Postgres 17.12 in Docker, with `pnpm bench`
(`scripts/bench.ts`). The synthetic runs repeat each demo scenario 10 times and
each trial 4 times (250 scenarios x 20 trials = 5,000 trials, 16.8 MB of JSON
per run). Numbers moved by about 30% between runs on this laptop. These are
from the last run (raw output in `docs/bench-results.txt`).

| measurement                                                       | median |
| ----------------------------------------------------------------- | ------ |
| ingest one demo run (125 trials, 0.9 MB): parse, validate, insert | 131 ms |
| ingest one synthetic run (5,000 trials, 16.8 MB)                  | 4.8 s  |
| compare v1 with v2 (25 scenarios), round trip from Node           | 2.0 ms |
| compare the two synthetic runs (250 scenarios), round trip        | 4.2 ms |
| same, `EXPLAIN ANALYZE` execution time                            | 2.5 ms |

`EXPLAIN ANALYZE` changed the query once. The first version filtered the trial
lookups with `ON j.cls = 'regressed'`, and the plan showed both index scans
running for all 250 scenarios before the result was thrown away (9.2 ms).
Moving the test inside the subquery turns it into a one-time filter that skips
the scan (3.1 ms in that run). The plan is in
[`docs/explain-compare-synthetic.txt`](docs/explain-compare-synthetic.txt).

## Testing

```bash
pnpm lint && pnpm typecheck
pnpm test               # 83 unit tests: schema, Wilson, classification, first difference, diffs
pnpm test:integration   # 48 tests against real Postgres (creates gate_viewer_test)
pnpm test:e2e           # Playwright: production build, seeds runs via the API, checks pages
docker build -t gate-viewer .
```

Wilson intervals are checked against every number agent-gate wrote into the
fixtures, to 1e-12. A query test caught Drizzle rendering an outer column
unqualified inside a correlated subquery, where it silently bound to the inner
table's column. The e2e suite also uploads a run whose transcripts, tool
arguments and judge reasons hold `<script>` tags and `javascript:` URLs and
checks that every page shows them as text. Two migrators started at once
against an empty database must both succeed, since the Docker image migrates
on start.
`.github/workflows/ci.yml` runs all of the above against a Postgres service
container.

UI decisions (color, type scale, dark mode) are in
[`docs/design-notes.md`](docs/design-notes.md).

## Limitations

- No authentication. Anyone who can reach the server can upload runs.
- No deletion or retention. Runs accumulate until the database is reset.
- A renamed scenario shows up as removed plus added.
- "First difference" pairs calls by position, with no alignment after the
  first divergence.
- `$regex` matchers in expected arguments run as JavaScript regular
  expressions. agent-gate uses Python's `re`, so unusual patterns may behave
  differently.
- Uploads are capped at 50 MB, counted while they stream, and parsed in
  memory.
- The run list and the compare pickers show the newest 200 runs.
- Only results schema 1.x is accepted. Unknown fields are ignored and reported
  as warnings.

## Notes on agent-gate's results format

agent-gate's schema leaves its objects open, and newer files carry fields
gate-viewer does not model, such as `trials[].counts_as_pass` and
`assertions[].call_index`. gate-viewer stores what it models and lists the rest
as warnings. It derives pass status itself from the status, the disagreement
and the run's policy. It places a failed assertion next to its call by
matching `expected` against the trial's calls, which also works for older
files that have no `call_index`.

## License

MIT, see [LICENSE](LICENSE).
