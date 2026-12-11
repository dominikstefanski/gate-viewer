# Design notes

All colors and sizes are custom properties on `:root` in `src/app/globals.css`.
Every new color needs a dark value.

## Color

Color is for status and for things you can click. Green (`--pass`), red
(`--fail`) and amber (`--disputed`) appear only as small marks and text, always
next to a word or a mark shape, so status never depends on color alone. The
error note's `--fail-tint` background is the one exception. Blue (`--action`)
is for links, the primary button, focus outlines and selection, and nothing
that can't be clicked or focused is blue. Everything else is ink, graphite and
1px rules, with no shadows or cards.

Trial marks carry status by shape first: filled square for pass, hollow for
fail, half-filled for disputed, dashed outline for judge error.

## Type scale

System font stacks for sans and mono, tabular figures on the whole body.

| token         | size      | use                                               |
| ------------- | --------- | ------------------------------------------------- |
| `--text-xl`   | 1.375rem  | page `h1`, weight 650                             |
| `--text-lg`   | 1.0625rem | section `h2`, weight 650                          |
| `--text-read` | 0.9375rem | transcript text and judge reasons                 |
| `--text-base` | 0.875rem  | tables, controls, body                            |
| `--text-sm`   | 0.8125rem | metadata, notes, tool calls                       |
| `--text-xs`   | 0.75rem   | column headers and labels, small caps, weight 600 |

Monospace is only for JSON, tool arguments, tool names and ids.

## Dark mode

Dark mode follows `prefers-color-scheme`. The theme toggle stores a `theme`
cookie, and the server renders `data-theme="light"` or `"dark"` on `<html>`
from it, so the first paint has the right theme. Dark values live under
`@media (prefers-color-scheme: dark)` with `:root:not([data-theme="light"])`,
and again under `:root[data-theme="dark"]`. Status and action hues are
retuned in dark mode to keep AA contrast.

## Queries per request

Every page is `force-dynamic` and reads Postgres on each request, so a run
posted to the API shows up on the next page load with no rebuild or
revalidation step. No page issues a query per row. The counts below are
statements per request and do not grow with the number of scenarios or
trials.

| request                     | statements | what runs                                                        |
| --------------------------- | ---------- | ---------------------------------------------------------------- |
| `/`                         | 1          | run list with three correlated counts                            |
| `/runs/[runId]`             | 2          | run header, then the scenario table                              |
| `/runs/.../trials/[trial]`  | 6          | run header, trial with scenario, then four lookups in parallel   |
| `/compare?base=&cand=`      | 4          | run list for the picker, two run headers, the compare query      |
| `/compare/[scenarioId]`     | 14         | two run headers, two trial picks, two five-statement trial loads |
| `POST /api/runs` (demo run) | 6          | one insert per table inside one transaction                      |

The trial picks are skipped when `bt` and `ct` are in the URL. Ingest inserts
in chunks of 1,000 rows, so a 5,000-trial run takes a few more statements.
