---

name: gate-viewer
description: Reads agent-gate runs and comparisons the way a chess book prints an annotated game.
colors:
paper: "oklch(97.6% 0.008 85)"
paper-2: "oklch(95% 0.01 85)"
paper-3: "oklch(91.5% 0.012 85)"
ink: "oklch(21% 0.008 70)"
graphite: "oklch(44% 0.01 70)"
faint: "oklch(50% 0.01 70)"
rule: "oklch(87% 0.01 80)"
rule-strong: "oklch(74% 0.012 75)"
action: "oklch(46% 0.15 256)"
action-tint: "oklch(93% 0.03 256)"
pass: "oklch(47% 0.12 152)"
fail: "oklch(49% 0.18 27)"
fail-tint: "oklch(94% 0.03 27)"
disputed: "oklch(49% 0.11 70)"
typography:
headline:
fontFamily: "ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
fontSize: "1.375rem"
fontWeight: 650
lineHeight: 1.25
letterSpacing: "-0.01em"
title:
fontFamily: "ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
fontSize: "1.0625rem"
fontWeight: 650
lineHeight: 1.25
body:
fontFamily: "ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
fontSize: "0.875rem"
fontWeight: 400
lineHeight: 1.5
fontFeature: "tnum"
read:
fontFamily: "ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
fontSize: "0.9375rem"
fontWeight: 400
lineHeight: 1.55
label:
fontFamily: "ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
fontSize: "0.75rem"
fontWeight: 600
letterSpacing: "0.05em"
fontFeature: "smcp, c2sc"
mono:
fontFamily: "ui-monospace, SF Mono, SFMono-Regular, Menlo, Consolas, Liberation Mono, monospace"
fontSize: "0.92em"
fontWeight: 400
rounded:
base: "3px"
tag: "2px"
mark: "1px"
spacing:
"1": "0.25rem"
"2": "0.5rem"
"3": "0.75rem"
"4": "1rem"
"5": "1.5rem"
"6": "2rem"
"7": "3rem"
components:
button-primary:
backgroundColor: "{colors.action}"
textColor: "{colors.paper}"
rounded: "{rounded.base}"
padding: "0.25rem 0.75rem"
height: "2rem"
button-primary-disabled:
backgroundColor: "{colors.paper-3}"
textColor: "{colors.faint}"
button-quiet:
backgroundColor: "transparent"
textColor: "{colors.action}"
rounded: "{rounded.base}"
padding: "0.25rem 0.75rem"
input-text:
backgroundColor: "{colors.paper}"
textColor: "{colors.ink}"
rounded: "{rounded.base}"
padding: "0.25rem 0.5rem"
height: "2rem"
segmented-option:
textColor: "{colors.graphite}"
padding: "0.25rem 0.75rem"
segmented-option-current:
backgroundColor: "{colors.ink}"
textColor: "{colors.paper}"
note:
backgroundColor: "{colors.paper-2}"
rounded: "{rounded.base}"
padding: "0.75rem 1rem"
note-fail:
backgroundColor: "{colors.fail-tint}"
divergence-mark:
textColor: "{colors.ink}"
rounded: "{rounded.tag}"
padding: "0 4px"
trial-mark:
size: "11px"
rounded: "{rounded.mark}"
---

# Design System: gate-viewer

## Overview

**Creative North Star: "The Annotated Game Score"**

A trial is printed like a game in a chess book: numbered moves in a narrow column, tool calls and results indented as side lines under the move that made them, grader comments in the margin beside the move they concern. In a comparison, the first move where two games part is marked once, in ink. The page is paper and ink with hairline rules; there are no cards, tiles, or sidebars.

Density is high and deliberate. Hierarchy comes from size and weight, not from containers. Color is held back for two jobs: status (pass, fail, disputed) and things you can act on. Everything else is ink, graphite, and rules. Light and dark are the same page: dark mode swaps paper for a soot ground and ink for paper-colored text, with status and action hues re-tuned for contrast.

All tokens live as custom properties on `:root` in `src/app/globals.css`, with dark values under `prefers-color-scheme: dark` and `[data-theme="dark"]` (a `data-theme="light"` override is respected).

**Key Characteristics:**

- Hairline rules instead of boxes; no box sits inside another box.
- One non-status hue (action blue), only on clickable things, focus, and selection.
- Status is always a shape or word first, with color repeating it.
- Tabular figures on the whole body.
- Every run, scenario, and trial shows a short stable id that is also its URL.

## Colors

Warm-neutral paper and near-black ink, with four small, saturated hues that each mean one thing.

### Primary

- **Ink Blue** (`action`): links, the primary button, focus outlines, caret, text selection (via `action-tint`), the dropzone's drag-over state, and the `:target` highlight on a linked transcript event (`action-tint`). Nothing decorative uses it.

### Tertiary (status)

- **Pass Green** (`pass`): passing trial marks (filled square), "passed" gate verdicts, fixed scenarios.
- **Fail Red** (`fail`): failing marks (hollow square), "failed" verdicts, regressed scenarios, failing assertion annotations and diff rows, flagged tool calls. `fail-tint` backs the error note only.
- **Disputed Amber** (`disputed`): disputed marks (half-filled square) and disputed verdict text.

### Neutral

- **Book Paper** (`paper`): page ground; also the text color on inverted elements (primary button, current segmented option, skip link).
- **Shaded Paper** (`paper-2`): table row hover, notes, JSON and code blocks, the divergent row in the move table.
- **Deep Paper** (`paper-3`): disabled button fill, the interval band in the strip.
- **Ink** (`ink`): body text, headings, the active nav underline, the divergence mark and its side line.
- **Graphite** (`graphite`): secondary text, column headers, speaker labels, ids, neutral and judge-error marks.
- **Faint** (`faint`): event indexes, zero counts, separators, absent values. Kept at 50% lightness so it still reads on paper.
- **Hairline** (`rule`): row dividers, turn dividers, header rule.
- **Strong Hairline** (`rule-strong`): table head rules, input and control borders, side-line and margin-note rules.

### Named Rules

**The Status-Only Color Rule.** Green, red, and amber appear only as small marks and text, always next to a word. Never as fills behind content, never as a theme.

**The Clickable Blue Rule.** If it is blue, it can be clicked or is focused. If it can be clicked and is not a status, it is blue (nav and breadcrumbs are graphite at rest and turn ink or blue on hover).

## Typography

**Body Font:** platform system sans (`ui-sans-serif, system-ui, ...`)
**Label/Mono Font:** platform system mono (`ui-monospace, SF Mono, ...`)

**Character:** Plain, legible, and native to the reader's OS. This is a known departure: the direction asked for a book face, and the build ships the system stacks because a bundled font needs the owner's approval to download (the Docker build is offline). Swapping in a licensed book face for body and headings is the intended next step; the scale below should survive that swap.

### Hierarchy

- **Headline** (650, 1.375rem, 1.25): the page `h1`, one per page.
- **Title** (650, 1.0625rem, 1.25): section `h2`; also turn numbers and compare class counts at weight 700.
- **Body** (400, 0.875rem, 1.5): tables, controls, prose. Tabular numerals throughout.
- **Read** (400, 0.9375rem, 1.55): transcript event text and judge reasons, the text people actually read. User turns set at weight 550.
- **Small** (0.8125rem): metadata, notes, tool calls, margin annotations.
- **Label** (600, 0.75rem, 0.05em, all small caps): table column headers, fact labels, speaker labels (USER, AGENT, TOOL).
- **Mono** (0.92em): JSON, tool arguments, tool names, and short ids.

### Named Rules

**The Size-and-Weight Rule.** Hierarchy comes from the scale and weights 400 / 550 / 600 / 650 / 700. Do not add containers, color, or decoration to make something look more important.

**The Measure Rule.** Reading text is capped: transcript column 46rem, judge text and rubric 70ch, row subtitles 52ch.

## Layout

One column inside a 88rem max page, padded 1.5rem (0.75rem under 720px). Spacing uses a 7-step scale from 0.25rem to 3rem; sections are separated by 2rem, tables by their own rules.

The transcript is a three-column score grid: a 3rem gutter for move numbers and event indexes, a reading column up to 46rem, and a margin of at least 15rem for annotations. Events use `subgrid` so every row aligns to the same columns. Comparisons put two transcripts on one row grid (one row per turn) so turn N starts on the same line on both sides; the move table registers the same call index on the same line.

Responsive: at 1100px the margin folds under the reading column (gutter shrinks to 2.25rem) and side-by-side views stack, each cell labeled with its side. At 720px the interval strip and row subtitles drop from the scenario table, trial marks stop wrapping, and inputs go full width.

## Elevation & Depth

Flat. There are no shadows anywhere. Depth is tonal and linear: `paper-2` and `paper-3` for shaded areas, hairline rules for structure, and a left side line for subordination (tool calls under a move, annotations in the margin).

### Named Rules

**The Hairline Rule.** Structure is drawn with 1px rules, not boxes. Tables have horizontal rules only; no vertical cell borders, no outer frame.

## Shapes

Nearly square. Controls, notes, and code blocks use a 3px radius; inline tags use 2px; trial marks use 1px. Borders are 1px (1.5px on marks). Dashed borders mean "not settled": the gate threshold on the interval strip, judge-error marks, and the upload dropzone.

The trial mark is the system's one recurring glyph, drawn in CSS: filled square for pass, hollow for fail, diagonally half-filled for disputed, dashed outline for judge error. Shape carries the status; color repeats it.

## Components

### Buttons

- **Shape:** gently squared (3px), min height 2rem.
- **Primary:** Ink Blue fill and border, paper text, 600 weight at the small size.
- **Hover / Focus:** brightness 1.08 on hover; global focus is a 2px Ink Blue outline offset 2px.
- **Disabled:** Deep Paper fill, strong hairline border, faint text.
- **Quiet:** transparent with Ink Blue text and a strong hairline border.

### Inputs / Fields

- **Style:** paper ground, strong hairline border, 3px radius, min height 2rem, small text. Labels sit above in Label size, graphite.
- **Focus:** border and 2px outline both turn Ink Blue, outline offset 0.

### Segmented control

- Strong hairline frame divided by hairlines. Options are graphite text; hover shades to `paper-2`; the current option inverts to ink fill with paper text. Used for filters, so it is ink, not blue.

### Navigation

- A thin top line, 3rem tall, with a 1px rule beneath: bold wordmark, then Runs / Compare / Upload in graphite. The current page is ink with a 2px ink underline. A bordered theme toggle (icon plus label; label hides under 720px) sits at the right.

### Data tables

- Full width, horizontal hairlines only, strong hairline above the head and below it. Column heads in Label style; first column flush left; numbers right-aligned. Row hover shades to `paper-2`. Removed scenarios stay in the table, struck through.

### Interval strip

- Pass rate as text first (`35/125 [0.21, 0.36]`), then an 8rem to-scale strip: hairline track, `paper-3` band for the Wilson interval, a 2px ink tick for the point estimate, and a dashed graphite line for the gate.

### Trial marks

- 11px squares (15px as links, 12px on phones) in a 3px-gap row, each linking to its trial. The current trial gets a 2px ink outline.

### Transcript events

- Numbered move in the gutter, speaker label in small caps, text at Read size. Tool calls and results are side lines: indented 1rem, 1px strong-hairline left rule, mono tool name. A flagged call turns its rule red; the divergent call turns it ink and carries the divergence mark.

### Divergence mark

- The words "first difference" in a 1px ink box, 700 weight, Label size. Used once per side; in the move table the divergent row also gets ink rules above and below and a `paper-2` fill.

### Notes and JSON

- Notes: `paper-2` block, 3px radius, small text; error notes use `fail-tint`. JSON: a collapsible mono summary with a CSS triangle that rotates 90deg (120ms ease-out) on open; the expanded block is `paper-2`, capped at 28rem tall.

## Do's and Don'ts

### Do:

- **Do** take every color from the `:root` custom properties and define both light and dark values for anything new.
- **Do** pair every status color with a word or a mark shape.
- **Do** show a pass rate with its interval, as text and on the strip.
- **Do** use hairline rules and side lines for structure, and `paper-2` for the rare shaded area.
- **Do** keep monospace to JSON, arguments, tool names, and ids.
- **Do** respect `prefers-reduced-motion`; the skeleton pulse is the only looping animation and stops under it.

### Don't:

- **Don't** use Ink Blue on anything that cannot be clicked or focused.
- **Don't** put status hues in backgrounds behind content (the error note's `fail-tint` is the one exception).
- **Don't** add shadows, gradients as decoration, cards, KPI tiles, or icon sidebars. (The disputed mark's two-stop split is a shape, not a gradient.)
- **Don't** nest boxes inside boxes or add vertical table borders.
- **Don't** hide removed scenarios; strike them through.
- **Don't** treat the system font stack as a deliberate brand choice; it is a stand-in until a book face is approved.
