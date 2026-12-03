# Benchmarks

`bun run bench` times the built status line (`dist/`) the way Claude Code runs it, one Node
process per draw, with your settings (a copy) in your real HOME. It reports what a process
costs, what that comes to at each refresh interval, and where a draw's time goes, phase by phase
and widget by widget, from the timings `CCSTATUSLINE_PROFILE=FILE` makes each render append to
FILE. Options: `--runs N` (per scenario, default 20), `--intervals 1,2,5,10`, `--samples N` (draws
per interval, default 8), `--config FILE`, `--transcript FILE`. Run `bun run build` first, and on
a quiet machine: other load shows up in the CPU columns.

Each run below is a section, newest first.

## What the numbers say

- **Starting the process is most of the cost.** Node starting and loading the bundle takes
  120-200 ms of the 170-260 ms a draw costs in CPU; `--version`, which renders nothing, costs
  nearly as much as a draw. Every widget together takes about 25 ms, and the data the widgets
  share (the transcript scan, usage, settings) under 15 ms.
- **So the refresh interval sets the cost**, at roughly 0.2 s of CPU a draw: about 20% of a core
  for one session at 1 second, 10% at 2, 5% at 5, 2% at 10. Each open session pays it.
- **Caching widgets would save little.** Rendering only some widgets on a draw saves at most the
  widgets' 25 ms of the draw's ~200 ms; the process still starts every time.
- **The widgets that cost most** are Test Progress (about 10 ms: it reads the latest run's events)
  and, when the git cache expires, the git widgets and Project Version (up to 15-20 ms for a
  `git` call).

## 2026-12-03: ccstatusline 2.27.1

11th Gen Intel(R) Core(TM) i7-1195G7 @ 2.90GHz (8 threads), Node v24.22.0, linux 7.0.0-44-generic. 20 runs a scenario, 8 draws an interval; transcript 3.6 MB.

### What a process costs

| Scenario | Wall (median) | CPU (median) | CPU (p90) | Reaching main |
| --- | --- | --- | --- | --- |
| `--version` (Node and the bundle starting) | 190 ms | 210 ms | 290 ms | - |
| First draw, cold session caches | 270 ms | 310 ms | 310 ms | 202 ms |
| Draws back to back | 245 ms | 275 ms | 450 ms | 181 ms |
| A draw every 1s | 180 ms | 200 ms | 370 ms | 127 ms |
| A draw every 2s | 185 ms | 210 ms | 260 ms | 122 ms |
| A draw every 5s | 230 ms | 250 ms | 330 ms | 130 ms |
| A draw every 10s | 150 ms | 170 ms | 190 ms | 113 ms |

### What a refresh interval costs

CPU per draw at that interval, times the draws a minute; one open session.

| Refresh interval | CPU a draw | CPU a minute | One core |
| --- | --- | --- | --- |
| 1s | 200 ms | 12.0 s | 20.0% |
| 2s | 210 ms | 6.3 s | 10.5% |
| 5s | 250 ms | 3.0 s | 5.0% |
| 10s | 170 ms | 1.0 s | 1.7% |

### Where a draw's time goes

Medians over the draws after the first; the first draw's in the last column.

| Phase | Median | First draw |
| --- | --- | --- |
| Reaching main (Node, bundle) | 149 ms | 202 ms |
| stdin | 2.5 ms | 3.2 ms |
| parse | 4.2 ms | 5.2 ms |
| settings | 5.5 ms | 7.2 ms |
| data | 4.4 ms | 5.5 ms |
| context | 0.3 ms | 0.3 ms |
| widgets | 24 ms | 34 ms |
| layout | 2.9 ms | 3.2 ms |
| Total to the last line | 196 ms | 260 ms |

### Widgets

Each widget's render (data the whole draw shares, such as the transcript scan and usage, is in the data phase). Slowest first.

| Widget | Median | p90 | Max | First draw |
| --- | --- | --- | --- | --- |
| test-progress | 10 ms | 20 ms | 27 ms | 19 ms |
| git-root-dir | 1.4 ms | 12 ms | 15 ms | 1.6 ms |
| project-version | 1.3 ms | 17 ms | 22 ms | 1.3 ms |
| context-bar | 1.1 ms | 1.7 ms | 3.0 ms | 1.2 ms |
| remote-control-status | 1.0 ms | 1.3 ms | 2.6 ms | 1.1 ms |
| git-ahead-behind | 0.4 ms | 5.3 ms | 7.4 ms | 0.4 ms |
| git-branch | 0.4 ms | 5.1 ms | 7.3 ms | 0.4 ms |
| session-usage | 0.4 ms | 0.6 ms | 0.9 ms | 0.4 ms |
| reset-timer | 0.3 ms | 0.5 ms | 0.8 ms | 0.4 ms |
| cache-hit-rate | 0.2 ms | 0.3 ms | 0.5 ms | 0.2 ms |
| ssh-status | 0.2 ms | 0.3 ms | 0.6 ms | 0.2 ms |
| current-working-dir | 0.2 ms | 0.3 ms | 0.5 ms | 0.2 ms |
| total-speed | 0.1 ms | 0.2 ms | 0.5 ms | 0.2 ms |
| model | 0.1 ms | 0.2 ms | 0.2 ms | 0.1 ms |
| session-name | 0.0 ms | 0.1 ms | 0.1 ms | 0.0 ms |

Load average 3-5 during this run (other sessions working), so the rows per interval vary by about 50 ms.
