# Benchmarks

`bun run bench` times the built status line (`dist/`) the way Claude Code runs it, one Node
process per draw, with your settings (a copy) in your real HOME. It reports what a process
costs, what that comes to at each refresh interval, and where a draw's time goes, phase by phase
and widget by widget, from the timings `CCSTATUSLINE_PROFILE=FILE` makes each render append to
FILE. Options: `--runs N` (per scenario, default 20), `--intervals 1,2,5,10`, `--samples N` (draws
per interval, default 8), `--sessions N` and `--seconds N` (the several-sessions run, default 6 and
120), `--config FILE`, `--transcript FILE`. Run `bun run build` first, and on
a quiet machine: other load shows up in the CPU columns.

Each run below is a section, newest first.

## What the numbers say

- **Starting the process is most of the cost.** Before 2.29.0, Node starting and loading the
  bundle took about 185 ms of a 260 ms draw; `--version`, which renders nothing, cost nearly as
  much as a draw. 2.29.0 brings that to about 100 ms of 165 ms (see the comparison below). Bare
  Node takes about 40 ms, so roughly 60 ms is still the bundle: compiling it, and running its
  top-level code (zod building its schemas is about 25 ms of that).
- **So the refresh interval sets the cost**: about 15% of a core for one session at 1 second,
  8% at 2, 3-4% at 5, 2% at 10 (2.29.0). Each open session pays it.
- **Loading only the configured widgets would save little**: a build with only the 15 widgets of
  these settings started about 5 ms faster. Most of what loads is shared code.
- **The render server takes Node's start out of a draw.** Through `ccstatusline-client`, a draw
  costs the client plus the server's render. Where the build could compile `src/ccstatusline-client.c`
  (Linux with a C compiler, not `CCSTATUSLINE_PORTABLE=1`), the client is one small process at
  about 1 ms of CPU; the sh script it falls back on, which the portable build ships alone, starts
  a shell and socat for 11-20 ms. With the server's 8-11 ms render, a draw costs about a tenth of a
  new process's CPU with the script, and a twentieth to a fortieth with the compiled client
  (2.34.1 and 2.43.0 runs).
- **Caching widgets saves at most their render**: every widget together takes about 30 ms of the
  165 ms; the process still starts every time. Measured in 2.32.0 with every widget reusing its
  output (refresh intervals), the widgets phase falls from 124 ms to 16 ms, while the data loaded
  before any widget renders (transcript scan, usage, status) stays at 18-30 ms, about 4% of a
  draw: not worth skipping for widgets that aren't due.
- **The widgets that cost most** are Test Progress (about 10-15 ms: it reads the latest run's
  events) and, when the git cache expires, the git widgets and Project Version (up to 15-20 ms for
  a `git` call).

## 2.28.1 to 2.29.0: startup

Medians from the two runs below (same settings, transcript and machine).

| | 2.28.1 | 2.29.0 |
| --- | --- | --- |
| `--version`, CPU | 220 ms | 130 ms |
| Reaching main | 185 ms | 98 ms |
| Total to the last line | 260 ms | 164 ms |
| CPU a draw, back to back | 320 ms | 200 ms |

What changed: `node:https` and `https-proxy-agent` load only for a request (an ES import of
`node:http(s)` loads undici, about 20 ms); the build minifies whitespace and syntax and leaves out
zod's 270 KB of locales; Node's compile cache keeps the compiled bundle between draws. Tried and
dropped: shortening identifiers (no faster than the minification kept), loading only the
configured widgets (about 5 ms).

## 2.34.1 to 2.35.0: the client and subagent transcripts

The same six sessions and method as the section below, with the client counted too; two runs of each
version in turn, under Node 26 on a machine that was throttling (89-98 C), so compare within this table.

| | 2.34.1 | 2.35.0 |
| --- | --- | --- |
| Client, CPU a draw | 14 and 20 ms | 0.8 and 0.9 ms |
| Server, one core | 1.8% and 2.7% | 0.9% and 1.0% |
| Client, server and child processes, one core | 3.6% and 5.5% | 1.1% and 1.5% |
| Server, CPU a draw with a 43 MB transcript and 4 subagents | 25 ms | 9 ms |

## 2.34.0 to 2.34.1: git calls

Six real sessions (transcripts up to 42 MB), each redrawing every 5 s through one render server for
90 s, two runs of each version in turn, with separate caches. Counting the calls starts a shell for
each, which is in the child processes' CPU.

| | 2.34.0 | 2.34.1 |
| --- | --- | --- |
| git calls a second | 4.15 | 0.43 |
| tmux calls a second | 0.37 | 0.11 |
| Server, one core | 2.5% | 1.4% |
| Its child processes, one core | 1.4% | 0.1% |

The git cache's 5 s matched the refresh interval, so about every second draw missed it. Commands
that read only refs now keep their output while the refs hold still.

## 2026-12-30: ccstatusline 2.43.0

11th Gen Intel(R) Core(TM) i7-1195G7 @ 2.90GHz (8 threads), Node v24.22.0, linux 7.0.0-48-generic. 20 runs a scenario, 4 draws an interval; transcript none.

Taken with `--intervals 1,5 --samples 4` from a git worktree of this repository, so the bench found no
transcript of its own, at a load average of 25-33 on 8 threads (other sessions linting and testing in
parallel): the process rows run 3-4 times the quiet 2.34.1 run's, so compare rows within this run.
The point of the run is the client: `dist/ccstatusline-client` is the compiled one here (statically
linked), and costs 1.0 ms of CPU a draw against 11 ms for the sh script and socat in the 2.34.1 run.
The several-sessions row is not comparable with 2.34.1's: under this load each session's git cache
expired between its draws far more often (2.19 git calls a second against 0.30), and the counting
shells for them make up most of the child processes' 23.7%; rerun on a quiet machine before reading
it as a regression.

### What a process costs

| Scenario | Wall (median) | CPU (median) | CPU (p90) | Reaching main |
| --- | --- | --- | --- | --- |
| `--version` (Node and the bundle starting) | 519 ms | 362 ms | 437 ms | - |
| First draw, cold session caches | 1312 ms | 726 ms | 726 ms | 622 ms |
| Draws back to back | 743 ms | 504 ms | 617 ms | 488 ms |
| Draws back to back, every widget reusing its output | 562 ms | 464 ms | 549 ms | 360 ms |
| A draw every 1s | 1098 ms | 569 ms | 691 ms | 598 ms |
| A draw every 5s | 1332 ms | 579 ms | 616 ms | 937 ms |

### What a refresh interval costs

CPU per draw at that interval, times the draws a minute; one open session.

| Refresh interval | CPU a draw | CPU a minute | One core |
| --- | --- | --- | --- |
| 1s | 569 ms | 34.1 s | 56.9% |
| 5s | 579 ms | 6.9 s | 11.6% |

### Through the render server

Draws back to back through `ccstatusline-client`: the client (the script's sh and socat, or the compiled one), and the server's CPU per draw.

| | Wall (median) | CPU a draw | One core at 1s |
| --- | --- | --- | --- |
| A new process each draw | 743 ms | 504 ms | 50.4% |
| ccstatusline-client and the server | 26 ms | 1.0 ms + 11 ms = 11 ms | 1.1% |

### Several sessions

6 idle sessions, each in its own clone of this repository and redrawing every 5s, through one render server: 145 draws in 120 s. Counting the processes starts a shell for each, which is in their CPU.

| git calls a second | tmux calls a second | Server, one core | Its child processes, one core |
| --- | --- | --- | --- |
| 2.19 | 0.03 | 2.1% | 23.7% |

### Widgets reusing their output

Draws back to back with every widget on an hour's refresh interval (refreshSeconds 3600), so each shows its last output; what is left is Node starting and the data every draw loads before any widget renders.

| Phase | Every widget renders | Every widget reuses |
| --- | --- | --- |
| Reaching main (Node, bundle) | 488 ms | 360 ms |
| stdin | 24 ms | 17 ms |
| parse | 21 ms | 19 ms |
| settings | 27 ms | 30 ms |
| data | 8.5 ms | 6.5 ms |
| context | 4.1 ms | 2.8 ms |
| widgets | 55 ms | 39 ms |
| layout | 10 ms | 12 ms |
| Total to the last line | 673 ms | 511 ms |
| CPU a draw | 504 ms | 464 ms |

### Where a draw's time goes

Medians over the draws after the first; the first draw's in the last column.

| Phase | Median | First draw |
| --- | --- | --- |
| Reaching main (Node, bundle) | 555 ms | 622 ms |
| stdin | 26 ms | 52 ms |
| parse | 22 ms | 25 ms |
| settings | 31 ms | 70 ms |
| data | 8.9 ms | 4.2 ms |
| context | 4.1 ms | 2.7 ms |
| widgets | 67 ms | 451 ms |
| layout | 11 ms | 5.4 ms |
| Total to the last line | 728 ms | 1232 ms |

### Widgets

Each widget's render (data the whole draw shares, such as the transcript scan and usage, is in the data phase). Slowest first.

| Widget | Median | p90 | Max | First draw |
| --- | --- | --- | --- | --- |
| git-root-dir | 14 ms | 89 ms | 89 ms | 47 ms |
| test-progress | 12 ms | 52 ms | 87 ms | 36 ms |
| project-version | 8.5 ms | 105 ms | 105 ms | 134 ms |
| weekly-usage | 3.5 ms | 11 ms | 11 ms | 11 ms |
| remote-control-status | 3.2 ms | 21 ms | 21 ms | 17 ms |
| git-branch | 3.1 ms | 38 ms | 38 ms | 20 ms |
| git-ahead-behind | 2.2 ms | 48 ms | 48 ms | 50 ms |
| git-ci-status | 2.2 ms | 39 ms | 39 ms | 19 ms |
| ssh-status | 1.9 ms | 14 ms | 14 ms | 0.8 ms |
| context-percentage | 1.9 ms | 3.7 ms | 3.7 ms | 29 ms |
| weekly-reset-timer | 0.9 ms | 1.5 ms | 1.5 ms | 4.9 ms |
| cache-hit-rate | 0.8 ms | 2.5 ms | 2.5 ms | 1.2 ms |
| reset-timer | 0.8 ms | 3.2 ms | 3.2 ms | 24 ms |
| current-working-dir | 0.6 ms | 0.8 ms | 0.8 ms | 0.3 ms |
| model | 0.6 ms | 9.4 ms | 9.4 ms | 0.8 ms |
| session-usage | 0.5 ms | 1.1 ms | 1.1 ms | 0.8 ms |
| total-speed | 0.4 ms | 0.7 ms | 0.7 ms | 7.9 ms |
| vim-mode | 0.3 ms | 0.5 ms | 3.6 ms | 0.2 ms |
| session-name | 0.1 ms | 0.2 ms | 0.2 ms | 0.0 ms |

## 2026-12-11: ccstatusline 2.34.1 (before its version bump)

11th Gen Intel(R) Core(TM) i7-1195G7 @ 2.90GHz (8 threads), Node v24.22.0, linux 7.0.0-48-generic. 20 runs a scenario, 4 draws an interval; transcript 1.5 MB.

### What a process costs

| Scenario | Wall (median) | CPU (median) | CPU (p90) | Reaching main |
| --- | --- | --- | --- | --- |
| `--version` (Node and the bundle starting) | 113 ms | 122 ms | 151 ms | - |
| First draw, cold session caches | 148 ms | 165 ms | 165 ms | 93 ms |
| Draws back to back | 153 ms | 171 ms | 181 ms | 98 ms |
| Draws back to back, every widget reusing its output | 140 ms | 156 ms | 162 ms | 98 ms |
| A draw every 1s | 127 ms | 146 ms | 156 ms | 80 ms |
| A draw every 5s | 137 ms | 156 ms | 162 ms | 85 ms |

### What a refresh interval costs

CPU per draw at that interval, times the draws a minute; one open session.

| Refresh interval | CPU a draw | CPU a minute | One core |
| --- | --- | --- | --- |
| 1s | 146 ms | 8.7 s | 14.6% |
| 5s | 156 ms | 1.9 s | 3.1% |

### Through the render server

Draws back to back through `ccstatusline-client`, then the sh script: the client's own processes (sh, socat), and the server's CPU per draw.

| | Wall (median) | CPU a draw | One core at 1s |
| --- | --- | --- | --- |
| A new process each draw | 153 ms | 171 ms | 17.1% |
| ccstatusline-client and the server | 14 ms | 11 ms + 8.5 ms = 19 ms | 1.9% |

### Several sessions

6 idle sessions, each in its own clone of this repository and redrawing every 5s, through one render server: 145 draws in 120 s. Counting the processes starts a shell for each, which is in their CPU.

| git calls a second | tmux calls a second | Server, one core | Its child processes, one core |
| --- | --- | --- | --- |
| 0.30 | 0.12 | 1.0% | 0.1% |

### Widgets reusing their output

Draws back to back with every widget on an hour's refresh interval (refreshSeconds 3600), so each shows its last output; what is left is Node starting and the data every draw loads before any widget renders.

| Phase | Every widget renders | Every widget reuses |
| --- | --- | --- |
| Reaching main (Node, bundle) | 98 ms | 98 ms |
| stdin | 3.8 ms | 3.8 ms |
| parse | 4.4 ms | 4.4 ms |
| settings | 6.4 ms | 6.3 ms |
| data | 4.9 ms | 4.9 ms |
| context | 0.5 ms | 0.7 ms |
| widgets | 18 ms | 5.8 ms |
| layout | 2.3 ms | 2.8 ms |
| Total to the last line | 138 ms | 127 ms |
| CPU a draw | 171 ms | 156 ms |

### Where a draw's time goes

Medians over the draws after the first; the first draw's in the last column.

| Phase | Median | First draw |
| --- | --- | --- |
| Reaching main (Node, bundle) | 95 ms | 93 ms |
| stdin | 3.7 ms | 3.9 ms |
| parse | 4.3 ms | 4.4 ms |
| settings | 6.1 ms | 6.4 ms |
| data | 5.0 ms | 5.1 ms |
| context | 0.5 ms | 0.4 ms |
| widgets | 18 ms | 18 ms |
| layout | 2.2 ms | 2.1 ms |
| Total to the last line | 136 ms | 134 ms |

### Widgets

Each widget's render (data the whole draw shares, such as the transcript scan and usage, is in the data phase). Slowest first.

| Widget | Median | p90 | Max | First draw |
| --- | --- | --- | --- | --- |
| test-progress | 3.2 ms | 3.7 ms | 8.6 ms | 3.6 ms |
| git-root-dir | 2.4 ms | 2.7 ms | 2.8 ms | 2.3 ms |
| project-version | 1.4 ms | 1.6 ms | 1.7 ms | 1.4 ms |
| context-bar | 1.1 ms | 1.2 ms | 1.2 ms | 1.0 ms |
| remote-control-status | 0.9 ms | 1.0 ms | 1.1 ms | 0.9 ms |
| git-ahead-behind | 0.5 ms | 0.7 ms | 0.7 ms | 0.5 ms |
| ssh-status | 0.4 ms | 0.5 ms | 0.5 ms | 0.4 ms |
| session-usage | 0.4 ms | 0.5 ms | 0.5 ms | 0.4 ms |
| git-branch | 0.4 ms | 0.5 ms | 0.5 ms | 0.4 ms |
| reset-timer | 0.4 ms | 0.4 ms | 0.4 ms | 0.4 ms |
| cache-hit-rate | 0.2 ms | 0.2 ms | 0.3 ms | 0.2 ms |
| current-working-dir | 0.1 ms | 0.2 ms | 0.2 ms | 0.1 ms |
| total-speed | 0.1 ms | 0.1 ms | 0.1 ms | 0.1 ms |
| model | 0.1 ms | 0.1 ms | 0.1 ms | 0.1 ms |
| ssh-status | 0.1 ms | 0.1 ms | 0.2 ms | 0.1 ms |
| session-name | 0.0 ms | 0.0 ms | 0.1 ms | 0.0 ms |

## 2026-12-04: ccstatusline 2.32.0
11th Gen Intel(R) Core(TM) i7-1195G7 @ 2.90GHz (8 threads), Node v24.22.0, linux 7.0.0-44-generic. 20 runs a scenario, 8 draws an interval; transcript 13.0 MB.

Taken at a load of 8-12 on 8 threads (a desktop with media playing and other Claude sessions), so the times run 3-4 times the quiet 2.29.0 run's: compare rows within this run, not across runs.

### What a process costs

| Scenario | Wall (median) | CPU (median) | CPU (p90) | Reaching main |
| --- | --- | --- | --- | --- |
| `--version` (Node and the bundle starting) | 415 ms | 350 ms | 830 ms | - |
| First draw, cold session caches | 1040 ms | 860 ms | 860 ms | 529 ms |
| Draws back to back | 860 ms | 635 ms | 870 ms | 459 ms |
| Draws back to back, every widget reusing its output | 400 ms | 430 ms | 600 ms | 285 ms |
| A draw every 1s | 595 ms | 585 ms | 710 ms | 354 ms |
| A draw every 2s | 455 ms | 500 ms | 840 ms | 231 ms |
| A draw every 5s | 725 ms | 605 ms | 1100 ms | 330 ms |
| A draw every 10s | 770 ms | 720 ms | 1090 ms | 369 ms |

### What a refresh interval costs

CPU per draw at that interval, times the draws a minute; one open session.

| Refresh interval | CPU a draw | CPU a minute | One core |
| --- | --- | --- | --- |
| 1s | 585 ms | 35.1 s | 58.5% |
| 2s | 500 ms | 15.0 s | 25.0% |
| 5s | 605 ms | 7.3 s | 12.1% |
| 10s | 720 ms | 4.3 s | 7.2% |

### Through the render server

Draws back to back through `ccstatusline-client`, then the sh script: the client's own processes (sh, socat), and the server's CPU per draw.

| | Wall (median) | CPU a draw | One core at 1s |
| --- | --- | --- | --- |
| A new process each draw | 860 ms | 635 ms | 63.5% |
| ccstatusline-client and the server | 70 ms | 20 ms + 55 ms = 75 ms | 7.5% |

### Widgets reusing their output

Draws back to back with every widget on an hour's refresh interval (refreshSeconds 3600), so each shows its last output; what is left is Node starting and the data every draw loads before any widget renders.

| Phase | Every widget renders | Every widget reuses |
| --- | --- | --- |
| Reaching main (Node, bundle) | 459 ms | 285 ms |
| stdin | 18 ms | 10 ms |
| parse | 19 ms | 14 ms |
| settings | 29 ms | 16 ms |
| data | 30 ms | 18 ms |
| context | 1.9 ms | 1.9 ms |
| widgets | 124 ms | 16 ms |
| layout | 13 ms | 8.5 ms |
| Total to the last line | 798 ms | 370 ms |
| CPU a draw | 635 ms | 430 ms |

### Where a draw's time goes

Medians over the draws after the first; the first draw's in the last column.

| Phase | Median | First draw |
| --- | --- | --- |
| Reaching main (Node, bundle) | 392 ms | 529 ms |
| stdin | 17 ms | 57 ms |
| parse | 19 ms | 47 ms |
| settings | 25 ms | 66 ms |
| data | 25 ms | 60 ms |
| context | 1.6 ms | 3.3 ms |
| widgets | 135 ms | 163 ms |
| layout | 9.6 ms | 14 ms |
| Total to the last line | 669 ms | 943 ms |

### Widgets

Each widget's render (data the whole draw shares, such as the transcript scan and usage, is in the data phase). Slowest first.

| Widget | Median | p90 | Max | First draw |
| --- | --- | --- | --- | --- |
| test-progress | 51 ms | 90 ms | 133 ms | 66 ms |
| git-root-dir | 7.5 ms | 59 ms | 113 ms | 10 ms |
| project-version | 6.6 ms | 76 ms | 128 ms | 13 ms |
| context-bar | 3.8 ms | 8.7 ms | 18 ms | 7.5 ms |
| remote-control-status | 3.1 ms | 7.4 ms | 14 ms | 6.3 ms |
| git-ahead-behind | 2.0 ms | 22 ms | 37 ms | 3.0 ms |
| git-branch | 1.9 ms | 26 ms | 35 ms | 3.7 ms |
| session-usage | 1.4 ms | 2.3 ms | 3.5 ms | 2.3 ms |
| reset-timer | 1.3 ms | 2.3 ms | 5.1 ms | 2.3 ms |
| cache-hit-rate | 0.8 ms | 1.2 ms | 9.2 ms | 1.3 ms |
| ssh-status | 0.7 ms | 1.3 ms | 3.3 ms | 5.3 ms |
| current-working-dir | 0.6 ms | 1.1 ms | 1.4 ms | 1.1 ms |
| total-speed | 0.5 ms | 0.7 ms | 1.9 ms | 0.9 ms |
| model | 0.4 ms | 0.6 ms | 4.9 ms | 0.7 ms |
| ssh-status | 0.1 ms | 0.2 ms | 1.0 ms | 0.2 ms |
| session-name | 0.1 ms | 0.2 ms | 0.3 ms | 0.2 ms |

## 2026-12-04: the render server

A short run (10 draws each way) while other work held the load average at about 20-25 on 8 threads, so both rows are slow; the ratio is the point. At a load of about 8, an earlier hand-timed run gave 30 ms (client) + 19 ms (server) against about 430 ms. Re-run with `bun run bench` on a quiet machine for absolute numbers.

### Draws back to back

Draws back to back through `ccstatusline-client`, then the sh script: the client's own processes (sh, socat), and the server's CPU per draw.

| | Wall (median) | CPU a draw | One core at 1s |
| --- | --- | --- | --- |
| A new process each draw | 735 ms | 515 ms | 51.5% |
| ccstatusline-client and the server | 195 ms | 30 ms + 65 ms = 95 ms | 9.5% |

## 2026-12-04: ccstatusline 2.29.0

11th Gen Intel(R) Core(TM) i7-1195G7 @ 2.90GHz (8 threads), Node v24.22.0, linux 7.0.0-44-generic. 20 runs a scenario, 8 draws an interval; transcript 6.2 MB.

### What a process costs

| Scenario | Wall (median) | CPU (median) | CPU (p90) | Reaching main |
| --- | --- | --- | --- | --- |
| `--version` (Node and the bundle starting) | 120 ms | 130 ms | 130 ms | - |
| First draw, cold session caches | 200 ms | 220 ms | 220 ms | 116 ms |
| Draws back to back | 185 ms | 200 ms | 250 ms | 116 ms |
| A draw every 1s | 140 ms | 150 ms | 180 ms | 84 ms |
| A draw every 2s | 140 ms | 155 ms | 190 ms | 86 ms |
| A draw every 5s | 170 ms | 185 ms | 190 ms | 81 ms |
| A draw every 10s | 165 ms | 185 ms | 210 ms | 105 ms |

### What a refresh interval costs

CPU per draw at that interval, times the draws a minute; one open session.

| Refresh interval | CPU a draw | CPU a minute | One core |
| --- | --- | --- | --- |
| 1s | 150 ms | 9.0 s | 15.0% |
| 2s | 155 ms | 4.7 s | 7.8% |
| 5s | 185 ms | 2.2 s | 3.7% |
| 10s | 185 ms | 1.1 s | 1.9% |

### Where a draw's time goes

Medians over the draws after the first; the first draw's in the last column.

| Phase | Median | First draw |
| --- | --- | --- |
| Reaching main (Node, bundle) | 98 ms | 116 ms |
| stdin | 3.9 ms | 4.2 ms |
| parse | 4.6 ms | 5.1 ms |
| settings | 6.5 ms | 7.1 ms |
| data | 6.1 ms | 6.6 ms |
| context | 0.3 ms | 0.3 ms |
| widgets | 29 ms | 46 ms |
| layout | 2.9 ms | 3.3 ms |
| Total to the last line | 164 ms | 189 ms |

### Widgets

Each widget's render (data the whole draw shares, such as the transcript scan and usage, is in the data phase). Slowest first.

| Widget | Median | p90 | Max | First draw |
| --- | --- | --- | --- | --- |
| test-progress | 13 ms | 19 ms | 23 ms | 22 ms |
| git-root-dir | 1.7 ms | 10 ms | 12 ms | 1.7 ms |
| project-version | 1.5 ms | 16 ms | 22 ms | 2.0 ms |
| context-bar | 1.2 ms | 1.4 ms | 1.5 ms | 1.2 ms |
| remote-control-status | 0.9 ms | 1.1 ms | 1.3 ms | 1.0 ms |
| git-ahead-behind | 0.5 ms | 6.0 ms | 8.3 ms | 7.7 ms |
| git-branch | 0.5 ms | 4.1 ms | 7.2 ms | 0.5 ms |
| session-usage | 0.4 ms | 0.5 ms | 0.6 ms | 0.4 ms |
| reset-timer | 0.4 ms | 0.4 ms | 0.5 ms | 0.4 ms |
| cache-hit-rate | 0.2 ms | 0.3 ms | 0.4 ms | 0.3 ms |
| ssh-status | 0.2 ms | 0.2 ms | 0.4 ms | 0.2 ms |
| current-working-dir | 0.2 ms | 0.2 ms | 0.3 ms | 0.3 ms |
| total-speed | 0.1 ms | 0.2 ms | 0.2 ms | 0.2 ms |
| model | 0.1 ms | 0.1 ms | 0.2 ms | 0.1 ms |
| ssh-status | 0.0 ms | 0.0 ms | 0.1 ms | 0.0 ms |
| session-name | 0.0 ms | 0.0 ms | 0.1 ms | 0.1 ms |

After the startup work. Load average fell from about 8 to 1.3 during this run, so single interval rows are noisy; the phase medians are steadier.

## 2026-12-04: ccstatusline 2.28.1

11th Gen Intel(R) Core(TM) i7-1195G7 @ 2.90GHz (8 threads), Node v24.22.0, linux 7.0.0-44-generic. 20 runs a scenario, 8 draws an interval; transcript 4.1 MB.

### What a process costs

| Scenario | Wall (median) | CPU (median) | CPU (p90) | Reaching main |
| --- | --- | --- | --- | --- |
| `--version` (Node and the bundle starting) | 200 ms | 220 ms | 240 ms | - |
| First draw, cold session caches | 360 ms | 410 ms | 410 ms | 217 ms |
| Draws back to back | 290 ms | 320 ms | 350 ms | 209 ms |
| A draw every 1s | 230 ms | 265 ms | 300 ms | 160 ms |
| A draw every 2s | 375 ms | 380 ms | 680 ms | 258 ms |
| A draw every 5s | 275 ms | 315 ms | 360 ms | 160 ms |
| A draw every 10s | 230 ms | 260 ms | 340 ms | 140 ms |

### What a refresh interval costs

CPU per draw at that interval, times the draws a minute; one open session.

| Refresh interval | CPU a draw | CPU a minute | One core |
| --- | --- | --- | --- |
| 1s | 265 ms | 15.9 s | 26.5% |
| 2s | 380 ms | 11.4 s | 19.0% |
| 5s | 315 ms | 3.8 s | 6.3% |
| 10s | 260 ms | 1.6 s | 2.6% |

### Where a draw's time goes

Medians over the draws after the first; the first draw's in the last column.

| Phase | Median | First draw |
| --- | --- | --- |
| Reaching main (Node, bundle) | 185 ms | 217 ms |
| stdin | 3.0 ms | 3.2 ms |
| parse | 5.2 ms | 5.9 ms |
| settings | 6.9 ms | 7.4 ms |
| data | 5.5 ms | 7.4 ms |
| context | 0.3 ms | 0.6 ms |
| widgets | 35 ms | 99 ms |
| layout | 3.4 ms | 5.2 ms |
| Total to the last line | 260 ms | 346 ms |

### Widgets

Each widget's render (data the whole draw shares, such as the transcript scan and usage, is in the data phase). Slowest first.

| Widget | Median | p90 | Max | First draw |
| --- | --- | --- | --- | --- |
| test-progress | 14 ms | 26 ms | 51 ms | 30 ms |
| git-root-dir | 2.1 ms | 12 ms | 18 ms | 9.4 ms |
| project-version | 2.0 ms | 20 ms | 35 ms | 26 ms |
| context-bar | 1.4 ms | 1.8 ms | 2.4 ms | 1.7 ms |
| remote-control-status | 1.0 ms | 1.3 ms | 2.1 ms | 1.4 ms |
| git-ahead-behind | 0.6 ms | 6.7 ms | 11 ms | 8.3 ms |
| git-branch | 0.6 ms | 5.7 ms | 10 ms | 7.0 ms |
| session-usage | 0.5 ms | 0.6 ms | 1.1 ms | 0.8 ms |
| reset-timer | 0.4 ms | 0.6 ms | 1.2 ms | 0.6 ms |
| cache-hit-rate | 0.3 ms | 0.4 ms | 0.5 ms | 0.4 ms |
| ssh-status | 0.2 ms | 0.3 ms | 1.2 ms | 0.3 ms |
| current-working-dir | 0.2 ms | 0.3 ms | 0.4 ms | 0.4 ms |
| total-speed | 0.2 ms | 0.2 ms | 0.3 ms | 0.2 ms |
| model | 0.1 ms | 0.2 ms | 0.3 ms | 0.2 ms |
| ssh-status | 0.0 ms | 0.1 ms | 0.1 ms | 0.1 ms |
| session-name | 0.0 ms | 0.1 ms | 0.1 ms | 0.1 ms |

Baseline before the startup work. Load average about 1.4 during this run.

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
