# Usage

Usage documentation for `ccstatusline`.

If you want the main project overview, return to [README.md](../README.md).

Once configured, `ccstatusline` automatically formats your Claude Code status line. The status line appears at the bottom of your terminal during Claude Code sessions.

## TUI Navigation

Everywhere in the TUI, `j`/`k` move up and down in lists, menus and move modes, and `h`/`l` cycle wherever left and right do, such as colors, separators and number formats. Text entry, search and the widget picker treat these letters as typed input, and widgets that have their own `h` or `l` keybinds keep them in the line editor.

Tab moves between Configure Line and Configure Colors for the same line, keeping the selected widget. Under a Powerline theme that manages the colors, it lands on the color line list, which says so.

Press `q` on the main menu to quit. With unsaved changes it asks whether to save, discard or keep editing; otherwise it exits straight away. `q` does nothing on other screens.

## Runtime Modes

- **Interactive mode (TUI)**: Launches when there is no stdin input
- **Piped mode (renderer)**: Parses Claude Code status JSON from stdin and prints one or more formatted lines
- **Version mode**: Prints the installed ccstatusline package version and exits when passed `--version`
- **Render server**: `ccstatusline-client` draws through a long-running ccstatusline (`--serve`) instead of starting Node; see [Render Server](#render-server)
- **Help**: `--help` (or `-h`) lists the options and environment variables; `man ccstatusline` has the same, and shell completions for bash and zsh cover them (`just install` puts both in `~/.local/share`)

```bash
# Interactive TUI
bun run start

# Piped mode with example payload
bun run example

# Print the installed package version
ccstatusline --version
```

## Available Widgets

### Claude & Session

- **Model** / **Output Style** / **Version** - Show the active Claude model, output style, and Claude Code CLI version. Model names omit trailing context suffixes like `(1M context)` by default; the Model widget's `s` key can show the suffix short (`Opus 4.6 1M`) or keep the name as Claude Code sends it. Use **Context Window** when you want the total window size shown.
- **Claude Session ID** / **Session Name** / **Agent Name** / **Claude Account Email** - Show session identifiers plus the currently signed-in Claude account email. Session Name uses the latest `/rename` title, falling back to the latest automatic Claude Code title when the session has not been renamed. Agent Name shows the name other Claude Code sessions use to message this one; it hides until Claude Code has written one. Claude Account Email names the account the usage credentials belong to, looked up from `api.anthropic.com` once per login; see [Usage Credentials and Cache](#usage-credentials-and-cache).
- **Claude Status** - Show the current Claude/Anthropic service status from `status.claude.com` (`ok` when the indicator is `none`, otherwise the indicator word such as `minor`, `major`, `critical`, or `maintenance`). Press `h` in the editor to add a 48-hour incident-history strip of eight six-hour blocks (oldest to newest), each colored by the worst incident overlapping that block: green (none), yellow (minor), orange (major), red (critical). Responses are cached for about five minutes; on network failure the widget shows the last fetched status while it is under an hour old, and `?` otherwise. With the history strip enabled the widget colors itself by severity, so per-widget foreground colors and theme foregrounds are skipped, like Custom Command's preserve-colors mode. Press `l` to make the widget a link to the status page (`https://status.claude.com`), in terminals that support OSC 8 hyperlinks.
- **Voice Status** - Show whether Claude Code voice input is enabled. It can render as an icon, icon plus text, plain text, or `voice on/off`, with optional Nerd Font microphone icons.
- **Fast Mode** - Show whether Claude Code's fast mode is on, from the status line's `fast_mode` field. It can render as icon plus text (`⚡ on` / `⚡ off`, the default), an icon with a state dot, plain text, or `fast on/off`, with optional Nerd Font lightning icons. It can hide while fast mode is off, and shows nothing on Claude Code versions that don't report fast mode.
- **Sandbox Status** - Show the effective `sandbox.enabled` value from Claude Code's layered project and user settings. It can render as a glyph, `SB: ON/OFF`, or `Sandbox: ON/OFF`, with optional Nerd Font lock icons. The value is refreshed after `/sandbox` changes, but is best effort when managed or CLI settings override files or sandbox initialization fails.
- **Thinking Effort** / **Vim Mode** / **Skills** - Show Claude thinking effort, the current vim editing mode, and skill activity from hook data. Thinking Effort reads live status JSON first, then `/model` or `/effort` transcript output, then settings fallback; it supports `low`, `medium`, `high`, `xhigh`, and `max`, shows `default` when no effort is set, and marks unknown future values with `?`. Claude Code reports Ultracode as `xhigh` in status line data; it does not expose Ultracode as a separate effort level. Thinking Effort can wrap its output in brackets and optionally color each known effort level separately; both options are off by default.
- **Session Clock** / **Session Cost** / **Session Cost Rate** - Show elapsed session time, the current session cost in USD, and that cost per hour (`Rate: $5.00/hr`). Session Cost Rate divides by the time Claude spent working (API time) by default, or by the whole session with clock time on, and shows nothing until a full minute of that time has passed.
- **Session Lines Changed** - Show the lines Claude added and removed this session, `(+156,-23)`, from the counts Claude Code reports. Unlike Git Changes, this counts Claude's edits rather than the working-tree diff: lines since committed or undone still count, and your own edits never do. It shows nothing until Claude Code reports the counts. Raw value mode drops the parentheses, and `g` sets the signs, sharing their settings with Git Changes.
- **API Time Share** - Show the share of the session's clock time spent waiting on the model, `API: 42%`, from the API and total durations Claude Code reports. Parallel requests (subagents) can add up to more API time than clock time, so it stops at 100%. It shows nothing during the session's first minute.
- **Last Turn Cost** - Show what the latest user turn cost so far, from your prompt through every request Claude made for it, next to the session cost averaged over its turns: `Turn: $0.42 (avg $0.18)`. Claude Code reports only the session total, so the widget records that total at each render, per turn, in a file per session under `~/.cache/ccstatusline/turn-costs/`. A turn that started before the widget was shown, or before a session was resumed, shows nothing until the next prompt. Claude Code's total starts from zero again when a session is resumed; once the widget has seen that, the average covers only the turns since. `a` hides the average; raw value mode shows the turn's cost alone.
- **Tool Usage Summary** - Show the tools Claude called most in the main conversation this session, from the transcript: `Read 30 · Edit 12 · Bash 5`. `n` sets how many tools to show (1 to 6, 3 by default). Subagents' calls are not counted, and MCP tools show by their tool name alone (`mcp__github__create_issue` is `create_issue`). It shows nothing before the first tool call.
- **Active Subagents** - Show how many of the session's subagents are running now, `2 agents` (raw value: `2`), from the agent files Claude Code keeps in the session's own folder beside the transcript. One that has written nothing for 10 minutes no longer counts, so a session killed mid-run doesn't leave a count behind. It shows nothing when none are running.

### Git

- **Git Branch** / **Git Root Dir** / **Git PR** - Show the current branch, repository root directory, and PR/MR details for the current branch with optional links. With a detached HEAD, Git Branch shows the short commit SHA in parentheses, except in a colocated JJ repository, where it uses the no-git placeholder (or hides it with `no-git`). Press `f` to abbreviate branch names in fish style: `feature/team/topic` becomes `f/t/topic`, and a single-segment name such as `main` becomes `m`. Detached commit IDs are unchanged, and links keep the full branch target. In a directory tracked by [dotbare](https://github.com/kazhala/dotbare), outside any git repo, Git Branch and Git Ahead/Behind answer for the dotbare repository (`DOTBARE_DIR`, default `~/.cfg`, with `DOTBARE_TREE`, default `~`, as its work tree), in a color of their own: bright yellow unless `p` sets another. Git Branch and Git Root Dir can cap their visible labels to a per-widget maximum width; truncation keeps OSC 8 hyperlink targets intact. Works with GitHub (`gh`) and GitLab (`glab`); SSH remote aliases are resolved with `ssh -G` before provider detection, while canonical GitHub/GitLab remotes keep their original forge hosts. For self-hosted hosts whose name contains neither token, whichever CLI is authenticated against that host (`gh auth status --hostname <h>` / `glab auth status --hostname <h>`) is used.
- **Git CI Status** - Summarize GitHub's CI jobs for the current branch as failing (`✗`), pending (`●`), and successful (`✓`) counts. Raw-value mode renders `failing`, `pending`, or `passing`; `-` means GitHub has none. The jobs are those of the branch's open pull request, or without one, of its newest pushed commit on `origin`, so a branch pushed straight to GitHub shows its CI too. `n` in the editor lists the jobs by name instead, failing ones first (`✗Build ●Test ✓Lint`). Each state draws in its own color, failing red, pending yellow and passing green; `p` in the editor changes them, sets one back to the widget's color, or turns part colors off. This widget is GitHub-only and uses the same cached `gh` lookup as Git PR, at most every 30 seconds.
- **Git Changes** / **Git Insertions** / **Git Deletions** - Show combined or separate insertion/deletion counts, with customizable signs through `g`.
- **Git Status** / **Git Staged** / **Git Unstaged** / **Git Untracked** / **Git Ahead/Behind** / **Git Conflicts** / **Git SHA** - Show compact repo-state indicators, upstream divergence, merge-conflict count, and the current short commit SHA.
- **Git Staged Files** / **Git Unstaged Files** / **Git Untracked Files** / **Git Clean Status** - Show file-level status counts and clean/dirty state. Git Clean Status supports custom clean/dirty glyphs through `g`; raw mode shows the words `clean` or `dirty`. When `git status` fails or times out, they show nothing instead of reporting a clean tree, and so do Git Status, Git Staged, Git Unstaged and Git Untracked.
- **Git Origin Owner** / **Git Origin Repo** / **Git Origin Owner/Repo** - Show parsed `origin` remote metadata.
- **Git Upstream Owner** / **Git Upstream Repo** / **Git Upstream Owner/Repo** / **Git Is Fork** - Show upstream remote metadata and whether the current repo is a fork. Git Is Fork displays `⑂` for forks by default and is hidden in a repository that is not a fork (`(no fork)` with its `not-fork` hide state off); press `g` to customize the glyph, or use raw mode for `true`/`false`.
- **Git Worktree** / **Git Worktree Mode** / **Git Worktree Name** / **Git Worktree Branch** / **Git Worktree Original Branch** - Show worktree status plus the active worktree's name and branch metadata. Git Worktree supports `f` for fish-style abbreviation, including `main` → `m`.

The count widgets (Git Changes, Git Insertions, Git Deletions, Git Conflicts and Git Staged/Unstaged/Untracked Files) count the whole repository, as Git Status does, even when the session is in a subdirectory or your git config sets `diff.relative`. Git Untracked Files counts each file inside a new directory. Under `status.showUntrackedFiles = no` it shows 0, as `git status` lists no untracked files there.

### Jujutsu (JJ)

- **JJ Revision** / **JJ Bookmarks** / **JJ Workspace** - Show the current change ID, bookmarks, or workspace name, with customizable prefix glyphs through `g`.
- **JJ Changes** / **JJ Insertions** / **JJ Deletions** - Show combined or separate insertion/deletion counts, with customizable signs through `g`. When `jj diff --stat` fails or times out, as in a stale workspace, they show `(no jj)` instead of zero counts.
- **JJ Root Dir** / **JJ Description** - Show the repository root directory name or current change description.

### Tokens, Usage & Context

- **Tokens Input** / **Tokens Output** / **Tokens Cached** / **Tokens Total** - Show current-session token counts. Input/output prefer cumulative transcript metrics and fall back to `context_window.total_input_tokens` / `context_window.total_output_tokens` when transcript metrics are unavailable; cached/total use transcript metrics.
- **Cache Hit Rate** / **Cache Read** / **Cache Write** - Show prompt-cache efficiency. Cache Hit Rate uses cache reads divided by cache reads plus cache writes; Cache Read and Cache Write include each value's share of prompt context. They default to the latest turn from `context_window.current_usage`, can switch to cumulative session totals, and can hide when empty. In the session scope Cache Hit Rate shows the `prompt_cache.hit_ratio` Claude Code reports (2.1.251 or later) when the payload has it, which needs no transcript read and counts a resumed session's earlier requests; without it, or with the transcript source chosen (`s`), it adds up the transcript's totals as before.
- **Cache Timer** - Show time remaining before the current prompt-cache entry expires. While a main-chain turn is active in the transcript, the widget shows the Working glyph (`🔥 HOT`), whether or not Claude Code reports cache state. Otherwise, when Claude Code provides usable `prompt_cache` data, it counts down to `expires_at` or shows `COLD` when `warm` is false. The reported `ttl` (`5m` or `1h`) controls the fresh/draining/urgent glyph thresholds. Without usable reported state (including `caching_observed: false`), it estimates expiry from the latest assistant request with cache activity. Either countdown turns `COLD` 5 seconds before the cache expires. Interrupts and local slash commands such as `/cost` end that working state without refreshing the cache anchor. The `t` setting selects a 5-minute or 1-hour TTL for this fallback countdown; it also supplies glyph thresholds when a reported expiry has no recognized TTL. The countdown renders as `4m 52s`, or `4m52s` in short time mode. Each state's glyph can be customized (Backspace in the glyph editor renders a state without one), and the widget can hide when neither reported state nor a transcript cache anchor is available.
- **Cache Misses** / **Last Cache Miss** / **Cache Miss Tokens** / **Cache If Cold** - Show the prompt cache statistics Claude Code reports for the main conversation (Claude Code 2.1.251 or later), the same figures as the `Prompt cache (main)` line of `/usage`. Cache Misses shows the misses out of the session's requests (`2/14`); a miss is a request that re-processed content the cache already held, so rebuilds after a compaction don't count. Its `f` key cycles what it counts: every miss (the default), only the unexpected ones (the misses minus Claude Code's `expected_rebuilds`, never below zero, `1/14`), or the misses by cause from `miss_causes`, most first (`ttl 3 · tools 1`; both TTL expiries count as `ttl`, and `system`, `server` and `tools` stand for the system prompt, server-side and tool changes). A mode whose field Claude Code doesn't send shows the total. With threshold colors on (`T`), its preset is green up to 3 misses, yellow from 4 and red from 7, counting the figure the mode shows. Last Cache Miss shows when the last miss happened and its likely cause (`3m ago, tools changed (+2)`, `5m TTL expired`, `system prompt changed (+120 chars)`); causes need Claude Code 2.1.260 or later and read `cause unknown` when Claude Code identified none. Cache Miss Tokens shows the tokens the misses wrote back to the cache (`310.2k`), and Cache If Cold what the next request re-caches if the cache has gone cold by then (`45.0k`). They read only the status line payload, so they render nothing until the session's first API response; Last Cache Miss also stays empty until the first miss, and Cache If Cold right after a compaction until the next request.
- **Input Speed** / **Output Speed** / **Total Speed** - Show session-average token throughput with an optional per-widget rolling window (`0-3600` seconds, up to an hour; `0` = full-session average). Token totals and speed metrics count repeated content-block records with the same response ID once, including interleaved records.
- **Context Length** / **Context Window** / **Context %** / **Context % (usable)** / **Context Bar** - Show current context length, total context window size, used/remaining percentage, usable-window percentage, or a progress bar. When Claude Code omits a percentage, the percentage calculated from its current usage counts input, cache-read, and cache-write tokens, excluding output tokens until a later turn reads them as input. Reported percentages retain precedence unless `CCSTATUSLINE_CONTEXT_WINDOW_SIZE` overrides the window, in which case percentages are recalculated from token usage. The window size comes first from that override, then Claude Code's reported `context_window.context_window_size`, then a model-name hint (e.g. a `[1m]` suffix), and finally a fixed fallback. The override accepts token counts or case-insensitive `k`/`M` suffixes, such as `200000`, `200k`, or `1M`, including decimal values and comma/underscore separators; values are rounded to whole tokens and ignored if invalid or below 1,000. Set `CCSTATUSLINE_CONTEXT_SIZE_FALLBACK` to a positive integer to override that last-resort fallback (defaults to `200000`) — useful when an older Claude Code does not report the window size for a 1M-context model, so the bar would otherwise read against 200k. Immediately after `/compact`, transcript fallback uses the latest `compact_boundary.postTokens` value until a new main-chain turn reports the current size, so the widgets do not retain the pre-compaction context.
- **Compaction Counter** - Show how many context compactions have been detected in the current session by scanning transcript compaction markers. It can render as icon plus number, text plus number, or number-only, and can hide while the count is zero. Two optional, independent per-item add-ons toggle extra detail: a trigger split (`↻ 3 (2 auto, 1 manual)`; a compaction whose trigger is missing or unrecognized is bucketed as `unknown`) and tokens reclaimed (`↻ 3 ↓887.0k`, each compaction's `preTokens - postTokens` floored at 0 and summed, shown only when greater than 0 — so very old transcripts predating the `postTokens` field display nothing). Its value selector can instead render the total count, one trigger count (`auto`, `manual`, or `unknown`), or reclaimed tokens as a standalone value; hide-when-zero applies to the selected value.
- **Turns Until Compaction** - Estimate how many turns are left before auto-compaction: `Compact in: ~6 turns`. A turn is one of your prompts and every tool call that answers it; background task notifications and messages from other sessions count toward the turn they arrive in. The room left under the usable window (as Context % (usable) computes it) is divided by the median growth of your last 5 turns since the last compaction. It shows nothing until 2 turns have finished or while the context isn't growing, and `compact due` once the context reaches the usable window. Raw value mode shows just the number.
- **Spend Limit Usage** / **Spend Limit Amount** / **Spend Limit Reset Timer** - For developers behind a Claude apps gateway with spend limits (Claude Code 2.1.251 or later). Spend Limit Usage shows the share of the limit used, as a percentage or bar, and can show the remaining share instead. Spend Limit Amount shows `$314.12 / $500.00` and renders nothing until the gateway reports the dollar figures (Claude Code and gateway 2.1.284 or later); it can add the limit's period to the limit (`$314.12 / $500.00/mo`), off by default. The period suffixes are `/day`, `/wk`, `/mo` and `/yr` (for `daily`, `weekly`, `monthly` and `yearly`, or `day`, `week`, `month` and `year`); a period the gateway names otherwise gets none. Spend Limit Reset Timer counts down to the limit's `resets_at` (`Spend Reset: 10d 12hr`), with the same time, compact, hours-only, reset date and bar options as Weekly Reset Timer, and reads `reset` once that time has passed. Its bars fill with the share of the period gone by, which needs a known period: a month is the calendar month before the reset, and with an unknown period the bar modes show the time left. Once the reset has passed, Spend Limit Usage reads 0% and Spend Limit Amount `$0.00 / $500.00` (the limit stays) until Claude Code reports the new period. All three read `rate_limits.spend_limit` from the status line payload only and never call the usage API; without a spend limit they render nothing.
- **Block Usage** / **Weekly Usage** / **Weekly Sonnet Usage** / **Weekly Opus Usage** / **Weekly Fable Usage** / **Extra Usage Utilization** / **Extra Usage Remaining** / **Extra Usage Used** / **Extra Usage Limit** / **Extra Usage Today** / **Extra Usage Daily Budget** / **Block Timer** / **Block Reset Timer** / **Weekly Reset Timer** - Show usage percentages, monthly pay-as-you-go overage usage, and current block/reset timing. Block Usage and the all-model Weekly Usage read the legacy flat API buckets when available and fall back per field to `session` and `weekly_all` entries in the newer `limits[]` response. The per-model widgets prefer `weekly_scoped` entries for Sonnet, Opus, and Fable, with legacy Sonnet/Opus buckets as fallbacks; Weekly Fable Usage renders nothing when the API reports no Fable quota. Block Usage, the weekly percentage widgets, and Extra Usage Utilization can show either used or remaining percentage in every display mode. Block and weekly usage bars can also show a time cursor: elapsed time in used mode, or time remaining in remaining mode. Extra usage widgets accept known extra-usage state as complete when an account has no monthly limit configured, avoid repeated refetches and stale `[Timeout]` output, and format amounts with the API-reported billing currency when available. On accounts with no plan limits (usage-based Enterprise plans), extra usage is all of the account's spend rather than overage beyond a plan; the label editor can change the Extra Usage widgets' `Overage` labels to read `Spend`. Extra Usage Limit shows the monthly limit itself, or `none` when extra usage is on without a monthly limit. Extra Usage Today shows the extra usage spent since 00:00 UTC, including claude.ai and other machines. The usage API only reports month-to-date totals, so ccstatusline keeps each login's total at the start of the UTC day in `~/.cache/ccstatusline/daily.json`: the last total it saw the previous day, zero on the 1st (extra usage resets then), or otherwise the first total it sees that day, which misses spend from before Claude Code was opened. Before the first charge of the month the API reports no utilization, so Extra Usage Utilization works it out from the amount spent and the monthly limit. Extra Usage Daily Budget divides what was left of the monthly limit at the start of today by the days left in the month, today included, optionally skipping future weekend days (today always counts), so the allowance stays the same while you spend today. It takes today's spend from the same record as Extra Usage Today; while that is unknown, it divides what's left now instead. It requires a monthly limit and amount spent, and displays zero once the limit is exhausted. Days are UTC days, since monthly limits reset at 00:00 UTC on the 1st. Reset timers can show remaining time, progress, or exact reset date/time with timezone and locale controls; while reset data is still arriving at startup, they show a labeled loading placeholder instead of a transient API error.
- **Block Forecast** / **Block Limit Timer** - Forecast the 5-hour block from the recent pace. Block Forecast shows the projected usage at reset (`→83.2%`), and Block Limit Timer shows how long until 100% (`Limit in: 1hr 13m`) when that comes before the reset. Both go away once the block reaches 100%, by the session's percent or, with Block Usage's `at-limit` or Block Reset Timer's `under-limit` hide state on, by those states' check (the usage API's percent), whichever gets there first. So they never sit next to the reset countdown. Each renders nothing until it has something to show, so they sit naturally right after the 5-hour usage widget. The pace is measured over the last 30 minutes from readings saved in `~/.cache/ccstatusline/session-usage-history.json`, kept separately for each Claude config directory and each login within it. A stretch with no status-line updates (the machine asleep, or usage on another device) is spread evenly across the gap, and a new block can be forecast once it is 10 minutes old.
- **Weekly Limit Timer** / **Weekly Fable Limit Timer** - Show how long until the all-models or the Fable-only 7-day limit at this week's average pace (`Weekly limit in: 1d 22hr 40m`, `Fable limit in: 2d 4hr`), when that comes before the window's reset. The pace is the window's percent over the time since it started, which is its reset time minus 7 days, so nights and days off count toward it. Each renders nothing during the window's first day, when the pace reaches the limit only after the reset, and at 100%, where Weekly Reset Timer takes over. They read the same percent and reset time as Weekly Usage and Weekly Fable Usage (Fable's window uses the all-models reset when the API sends none of its own), and save no history.

Block Usage was previously named Session Usage. Its default label is now `5h:`, while the saved widget type remains `session-usage` and custom labels are preserved.

An explicit per-model quota at 0% is shown even when its reset timestamp is still missing; the time cursor appears only once a usable window is available. Weekly Fable Usage uses the label `Weekly Fable:` and stays empty when the API reports no Fable quota.

### Usable context estimate

**Context % (usable)** estimates the budget available before auto-compaction. It uses 80% of the full context window by default. These Claude Code settings affect only this widget's usable budget; **Context Window**, **Context %**, and **Context Bar** continue to describe the full window.

- `CLAUDE_CODE_AUTO_COMPACT_WINDOW` sets the compaction window in tokens, ahead of Claude Code's top-level `autoCompactWindow` setting. Environment values accept numbers or `k`/`M` suffixes and are bounded to 100,000–1,000,000 tokens, then capped at the full model window. Suffixes require Claude Code 2.1.304 or later.
- Settings are read from Claude Code's user directory (`CLAUDE_CONFIG_DIR`, otherwise `~/.claude`) and the payload's project directory. Project-local settings override project settings, then user-local and user settings. The reader refreshes these values on each render and leaves malformed files untouched.
- `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` accepts a percentage from 1 through 100. It can lower the 80% estimate, but cannot raise it. For example, `60` with a 200,000-token compaction window gives a 120,000-token usable budget.
- `DISABLE_AUTO_COMPACT=1`, `DISABLE_COMPACT=1`, or Claude Code's `autoCompactEnabled: false` makes the widget use the full model window. The environment switches also accept `true`, `yes`, and `on` (case-insensitive).

The exact live compaction threshold is not included in the status payload. This remains an estimate: model-specific reserves, per-model `modelSettings`, managed settings, and CLI-only overrides may make Claude Code compact at a different point. See [Claude Code's compaction settings](https://code.claude.com/docs/en/settings-reference#autocompactwindow) and [environment variables](https://code.claude.com/docs/en/env-vars). The separate `CCSTATUSLINE_CONTEXT_WINDOW_SIZE` override changes the full window for every context widget and takes precedence over the reported size; its percentage is recalculated from token usage.

### Environment, Layout & Custom

- **Current Working Dir** / **Terminal Width** / **Memory Usage** - Show the current working directory, detected terminal width, and system memory usage. Current Working Dir can prepend an optional custom glyph, including when raw-value mode replaces the `cwd:` label. When combining home abbreviation with a segment limit, `~` is preserved without counting toward that limit. Press `l` in its editor to cycle clickable links (`off` → file manager → VS Code → Cursor → Zed). The displayed path still honors home abbreviation, segment limits, and fish-style shortening, while the link always targets the original absolute directory. File-manager links use `file://` URLs on POSIX and Windows, including UNC shares; local terminals need OSC 8 hyperlink support.
- **Test Progress** - Show this project's latest [test-progress](#test-progress-pane) run: `1179/4716 ✗2` while it runs (`~` marks a total guessed from the last run), `✓4712 · 12m ago` or `✗3 · 2h ago` once it ends, `aborted` if it was stopped. ✓ is green and ✗ red by default; `p` opens the part colors, where ✓, ✗, the test numbers, the time since and the layout each take a color (or the widget's), and Space turns them all off. `t` cycles the time since between `12m ago`, `12m` and none. `l` adds the layout a run started here would open, before the run: `right`, `left`, `top`, `bottom`, `header` or `footer` (test-progress's `compact-top` and `compact-bottom`), `verbose` or `off`; it is off by default, and shows only inside tmux. A session Claude Code's daemon runs (a background or resumed session) has no tmux pane of its own, so the widget takes the pane running `claude` in the session's directory; it shows `(none)` when no pane is, and `(2 sessions)` when that many are and it can't tell which. `b` cycles the bar: off, while a run goes (`[█████░░░░░] 2458/4916 ✗2`), and always, which keeps it after the run as the passed share, its passed cells in the ✓ color and the failed ones in the ✗ color (`[████████░░] ✗3`) unless a gradient colors it. With a bar on, `w` sets its width (1-40 cells, 10 by default), `n` leaves out the counts the bar stands for (the failures stay), and `s` drops the `[ ]`; `B` picks its style, gradient and animation as for any bar. `F` sets which fields show, in two lists: one while no run goes (by default `layout · [bar] result · age`) and one while a run goes (`layout · [bar] progress failed`). The fields are `layout`, `tasks` (the session's background shells, Monitors and agents running now, else how many have ended, from claude-tasks; test runs are not counted), `bar`, `progress` (done/total), `passed`, `failed`, `skipped`, `total`, `percent`, `result` (`✓N`, `✗N`, `aborted`) and `age`, each with the separator that follows it; a field with nothing to show drops out with its separator. In the editor ←→ changes a field, `s` its separator, `a` adds one, `d` deletes, `[` `]` move it, Tab switches lists and `r` restores the default. The keys above set each field's format (`l` the layout, `t` the age, `b` `w` `n` `s` the bar) and `p` their colors. The `no-run` hide state hides it until the project has a run, and `stale-run` once the latest run ended over 30 minutes ago.
- **Test Notify** - Show what of this session the [claude-tasks notification](#test-notify) has: `off`, `tests` or `all`, as an icon, a word or both.
- **Transcript Path** - Show the path to the current session's transcript file.
- **Remote Control Status** - Show whether Claude Code remote control is attached to the current session. The `name` and `icon-name` formats show the session's name as remote control lists it while connected (`remote` until the session is named) and `off` otherwise; with the `off` hide state on, the widget only appears while connected, as just its icon or as the name.
- **Project Version** - Show the version of the project the session is in, e.g. `v2.22.0`. It reads the nearest manifest from the session's directory up to the repository root (the home directory outside a repository): `package.json`, `Cargo.toml` (`[package]`, then `[workspace.package]`), `pyproject.toml` (`[project]`, then `[tool.poetry]`), `composer.json`, `deno.json`, `VERSION` or `version.txt`, in that order within a directory, and a manifest without a version does not stop the search. Without one it uses the nearest version tag (`v1.2.3` or `1.2.3`, from `git describe`). `s` limits it to manifests or to tags. Options: `+N` for the commits since the tag when the version shown is that tag's, `*` for a manifest version with no tag yet (bumped, not released), each in a color of its own (`+N` yellow, `*` bright red; `p` changes them, Space in that editor turns them off), and the `version-source` format names where it came from, `v2.22.0 (package.json)` or `(tag)`. Raw value drops the `v`. Hidden where there is no version unless its `none` hide state is turned off, which shows `(no version)`.
- **SSH Connection** - Show that the session is reached over SSH, and nothing when it is local: an icon (the default), icon and host, the host, `user@host`, the client's address, or `ssh`. Inside tmux it asks the pane's tmux session for `SSH_CONNECTION` (`tmux show-environment`), which tmux refreshes on every attach, so a session started locally and reattached over SSH shows it, and one reattached locally stops showing it, whatever the pane's own environment still says. Outside tmux, or when the tmux session has no value, `SSH_CONNECTION`, `SSH_CLIENT` and `SSH_TTY` decide. That needs `SSH_CONNECTION` in tmux's `update-environment`, as it is by default.
- **Custom Text** / **Custom Symbol** / **Custom Command** / **Link** - Add user-defined text, a single symbol or emoji, custom command output, or a clickable OSC 8 hyperlink.
- **Separator** / **Flex Separator** - Add a manual divider or a width-filling flexible spacer. Manual separators stay saved but are hidden in Powerline mode, reappearing when it is disabled; flex separators still work there as layout spacers.

## Terminal Width

Status lines use the full terminal width minus 5 columns of padding: longer lines are truncated there, and flex separators right-align against it. Outside fullscreen rendering, Claude Code shows notifications such as the context-low warning on the same row, and on narrow terminals they may cut the status line short.

Settings files from earlier versions may still carry `flexMode` and `compactThreshold`, from the removed **Full width minus 40** and **Full width until compact** modes. They are ignored, and the next save from the TUI removes them.

Flex separators expand against the detected width in both regular and Powerline rendering. If width detection is unavailable, they render like normal separators until a terminal width is available, unless a maximum line width is set (below), which then stands in for it.

### Maximum line width

On a wide terminal, flex separators can leave a gap wide enough to lose the right-hand widgets. **Max Line Width** under **Configure Status Line** caps every line at a number of columns: flex separators fill only up to it, and a longer line is truncated there. A terminal narrower than the cap still wins, with its 5 columns of padding. In `settings.json` it is `maxLineWidth` (`0-9999`; `0`, the default, is no limit), and `CCSTATUSLINE_MAX_WIDTH` overrides it, `0` there turning a configured limit off:

```bash
CCSTATUSLINE_MAX_WIDTH=140 ccstatusline
```

If ccstatusline cannot detect your terminal width, set `CCSTATUSLINE_WIDTH` to a positive integer to override probing:

```bash
CCSTATUSLINE_WIDTH=160 ccstatusline
```

The override is checked before automatic width detection, so it also works in wrapper processes, IDE integrations, nested PTYs, and Windows environments where probing may be unavailable. Invalid values such as `0`, negative numbers, or non-numeric strings are ignored and ccstatusline falls back to normal detection.

Claude Code 2.1.153 and later set `COLUMNS` to the current terminal width when running the status line. ccstatusline reads it after `CCSTATUSLINE_WIDTH` and before any probing, so on current Claude Code versions no width-detection subprocesses run. Invalid values fall back to detection the same way.

On Linux, width detection first uses `/proc` and the terminal device directly, avoiding subprocesses when that probe succeeds. Portable `ps`/`stty` fallbacks run without shell wrappers. A probe result is reused throughout one render. If no width is found, that result can also be cached for the same session across renders (default: 5 seconds); a detected width is always re-probed on the next render so resizes take effect immediately. Adjust **Terminal Width Cache TTL** under **Configure Status Line**, or set `terminalWidthCacheTtlSeconds` to `0-300` in `settings.json`; `0` disables the cache across renders.

### Test Notify

claude-tasks (the `~/.shell` dotfiles) keeps one notification for every session's background tasks and test runs. Test Notify shows what of this session goes there: `off`, `tests` (test runs only) or `all`. Set it with `claude-tasks notify [off|tests|all|next]` (the tmux option `@claude_notify`; `CLAUDE_NOTIFY` wins). It shows nothing outside tmux.

- `f` cycles the format: icon and word, icon, word.
- `s` drops the parentheses around the word: `all` for `(all)`.
- `g` sets the icon of each status. By default off and tests share one, told apart by color; Backspace leaves an icon out.
- `p` sets a color for each status's icon (off dim gray, tests and all cyan) and one for the word (dim gray).
- `h` hides it at the statuses you pick, such as `all`, to see it only when something is held back.

## Test Progress Pane

test-progress (from the `~/.shell` dotfiles) runs a project's tests and shows the run in a tmux pane beside the pane that started it. Its layout comes from the `@test_progress_pane` tmux option, which ccstatusline sets for you:

| Mode | Pane |
|------|------|
| `right` | The live view beside this pane (test-progress's default, 45%) |
| `left` | The same, on the left |
| `bottom`, `top` | The live view below or above this pane, half the height |
| `compact-bottom`, `compact-top` | 4 rows below or above this pane: the running test, its file and the progress bar |
| `verbose` | Half the width beside this pane, listing every test under its file |
| `off` | No pane |
| `default` | Clears this pane's setting (falls back to the window, session and global values) |
| `header`, `footer` | Other names for `compact-top` and `compact-bottom`, as the Test Progress widget shows them |
| `next` | The next of right, bottom, left, top, compact-bottom, compact-top and off |
| `toggle` | Closes the open test pane, or opens it again on the project's latest run |

```bash
ccstatusline --test-view             # the mode this pane uses, and whether it is set here or inherited
ccstatusline --test-view compact-top # this pane only
ccstatusline --test-view off --global  # the default for every pane without its own setting
ccstatusline --test-view next        # right, bottom, left and so on in turn
ccstatusline --test-view toggle      # hide or show the test pane
```

When test-progress is installed, setting a mode runs `test-progress layout`, which also lays a test pane already open in the window out again, still showing its run, and has the status line ask tmux for the layout again on its next draw (it otherwise keeps tmux's answer for 15 seconds); without it, `--test-view` sets the tmux option itself and the next run uses it. The `~/.shell` dotfiles also have `/test-pane` commands that do the same without a model turn.

To show and hide the test pane with a key, bind `toggle` in tmux.conf (here prefix + `T`):

```tmux
bind T run-shell -b 'tmux display-message "$(ccstatusline --test-view toggle -t #{pane_id} 2>&1)"'
```

It works from any pane of the window, the test pane included, and during a run or after one; the run goes on while its pane is hidden, and the Test Progress widget keeps showing it. The pane comes back in the layout it had. While hidden, later runs open no pane either.

In Claude Code, the plugin's `/ccstatusline:tests [mode] [--global]` command does the same. The setting is a pane option, so each Claude session keeps its own, and tmux falls back to the window, session and global values. `TEST_PROGRESS_PANE` in test-progress's environment overrides the option. The Test Progress widget shows the mode a run would use and the project's latest run.

## Powerline Separators and Caps

Powerline Setup offers more than 30 separator presets, with matching start and end caps: triangles, rounds, thin rounds, blocks, slants, flames and waveforms. Left-facing characters invert their background automatically. Press `x` in the separator editor to enter a character by its hex code, and in Colors to enter a hex color (Truecolor only).

## Powerline Auto-Alignment

Powerline Setup can align widgets into shared columns across multiple status lines; press `a` there to toggle **Align Widgets**. When auto-alignment makes a naturally wide value stretch later columns, select that widget in the line editor and press `x` (**exclude align**). The selected widget and everything after it on that line keep their natural widths, while earlier columns remain aligned. This control is available only when Powerline auto-alignment is enabled and the selected widget is not merged into the previous widget.

## Global Options

Configure global formatting preferences that apply to all widgets:

![Global Options](https://raw.githubusercontent.com/sirmalloc/ccstatusline/main/screenshots/global.png)

### Default Padding & Separators

- **Default Padding** - Add consistent padding around each widget
- **Padding Side** - Choose whether default padding applies to **Both** sides (default), **Left only**, or **Right only**
- **Default Separator** - Automatically insert a separator between all widgets
  - Press **(p)** to edit padding
  - Press **(d)** to cycle padding side
  - Press **(s)** to edit separator
- Manual separators look past widgets that render empty, so the intended separator remains between visible neighbors without duplicating an earlier visible boundary. Inherited separator colors come from the actual preceding visible widget.

<details>
<summary><b>Global Formatting Options</b></summary>

- **Inherit Colors** - Default separators inherit foreground and background colors from the preceding widget
  - Press **(i)** to toggle
- **Global Bold** - Apply bold formatting to all text regardless of individual widget settings
  - Press **(o)** to toggle
- **Minimalist Mode** - Force widgets into raw-value rendering globally for a cleaner, label-free status line
  - Press **(m)** to toggle
- **Number Formatting** - Choose precise, compact, or whole-number output independently for token, speed, percent, memory, and cost values
  - Press **(n)** to configure each number type; a global choice overrides per-widget formatting for that type
- **Override Foreground Color** - Force all widgets to use the same text color, or a whole-line **gradient** (see below)
  - Press **(f)** to cycle through colors
  - Press **(g)** to choose a gradient
  - Press **(x)** to clear override
- **Override Background Color** - Force all widgets to use the same background color
  - Press **(b)** to cycle through colors. Both overrides cycle disabled, **none**, then each color; **none** forces no color, leaving a transparent background or the terminal's default foreground.
  - Press **(c)** to clear override

</details>

> 💡 **Note:** These settings are applied during rendering and don't add widgets to your widget list. They provide a consistent look across your entire status line without modifying individual widget configurations.

> ⚠️ **VSCode Users:** If colors appear incorrect in the VSCode integrated terminal, the "Terminal › Integrated: Minimum Contrast Ratio" (`terminal.integrated.minimumContrastRatio`) setting is forcing a minimum contrast between foreground and background colors. You can adjust this setting to 1 to disable the contrast enforcement, or use a standalone terminal for accurate colors.

## Widget Styles

Widget styles are preset visual themes that control separators, padding, and rendering mode. Select a style from the TUI's **Widget Style** menu or set `widgetStyle` in your settings JSON.

| Style | Description |
|-------|-------------|
| **Minimal** | Widgets separated by a single space, no padding, compact display |
| **Pure** | Bold foreground text only, space-separated (with padding), no backgrounds |
| **Slashed** | Forward slash `/` separators between widgets |
| **Classic** | Default style with configurable separators (existing behavior) |
| **Bubble** | Rounded bubble segments with colored backgrounds (requires Powerline fonts) |
| **Rainbow** | Powerline arrows with cycling background colors (requires Powerline fonts) |

> When a non-classic widget style is active, it controls the separator, padding, and powerline configuration. Individual widget colors and bold settings still apply on top of the style. Powerline color themes can still be changed for bubble and rainbow styles.

## Widget Styling

The color editor can adjust foreground color, background color, bold, dim, and gradients per widget:

- Use `←` / `→` to cycle the selected foreground or background color.
- Press `f` to switch between foreground and background editing.
- Press `a` (256-color or truecolor mode) to pick from the 256-color palette. Arrow keys move through a grid of all 256 colors while the preview follows; type a number to jump straight to that color. `Enter` keeps the color, `ESC` restores the previous one.
- Press `x` (truecolor mode) to enter a hex color.
- Press `b` to toggle bold.
- Press `d` to cycle dim styling: off → whole widget → parenthesized text only → off.
- Press `r` to reset styling on the selected widget, or `c` to clear styling on every widget in the line.

## Gradient Colors

A foreground color can be a multi-stop **gradient** instead of a solid. Colors interpolate in OKLab for perceptually even blends. A gradient value takes one of three forms, all prefixed `gradient:`:

- **Named preset** — `gradient:atlas` (case-insensitive). Built-in presets: `atlas`, `cristal`, `teen`, `mind`, `morning`, `vice`, `passion`, `fruit`, `instagram`, `retro`, `summer`, `rainbow`, `pastel`.
- **Dash stops** — `gradient:RRGGBB-RRGGBB[-RRGGBB...]` (two or more bare or `#`-prefixed hex stops).
- **Comma stops** — `gradient:hex:RRGGBB,#RRGGBB,RRGGBB` (two or more `hex:`/`#`/bare stops).

Gradients apply at **two scopes**:

- **Per-widget** — set a widget's color to a gradient so its text carries its own self-contained sweep. In the color menu (foreground, 256-color or truecolor mode), press **(g)** to open the gradient picker, then choose a preset or enter custom start/end hex stops.
- **Whole line** — set `overrideForegroundColor` to a gradient spec to paint the entire status line with one continuous sweep, each character colored by its column position. In the Global Overrides menu, press **(g)** on Override FG Color to open the same gradient picker, or author the value directly in `settings.json`.

Gradients self-degrade where they can't render: at Basic or No Color levels, gradient settings are preserved but render as plain text. In Powerline mode, global foreground gradients color widget text while separators and caps keep Powerline's normal foreground/background contrast rules; per-widget gradients collapse to their first stop when using 256-color or truecolor output.

## Claude Code Status Line Settings

If `ccstatusline` is already on your `PATH`, for example a local build, choose **Use existing local install** in the install menu. It writes the bare `ccstatusline` command to Claude Code's settings and skips the package manager. The option is disabled when the command isn't found.

The main menu's **Configure Status Line** sets Claude Code's refresh interval and ccstatusline's cache settings. The refresh interval is part of Claude Code's `statusLine` setting, so it needs ccstatusline installed in Claude Code; until then its row reads `(install first)`. Claude Code versions >=2.1.97 support `statusLine.refreshInterval`; ccstatusline can set it to `1-60` seconds, defaults fresh supported installs to `10` seconds, and removes the setting when the input is left empty. Reinstalling preserves an existing refresh interval even if the Claude Code version check fails.

### Refresh Intervals

The refresh interval above is ccstatusline's own (`refreshSeconds`), and a widget can have one of its own: `R` in the line editor, in seconds, or empty to follow the global one. Claude Code then draws as often as the shortest interval asks (ccstatusline writes its `refreshInterval` when you save; the Refresh Interval row saves itself and Claude Code's at once, like before), and on each draw a widget whose interval hasn't passed shows its last output instead of rendering again. So a clock can tick every second while git and usage widgets render every five, or a slow custom command every minute. A widget's last output is kept per session in `~/.cache/ccstatusline/widget-output/`; editing the widget or a new terminal width renders it again at once. Claude Code also draws after events, such as a tool finishing, and a slow widget ignores those; turn on "also on activity" (`a` in the same editor) and it renders again as soon as the session has moved on (the transcript grew), so a git widget on a minute shows a checkout at the next draw. The preview moves an animated bar only on the draws its widget renders on, as the status line does. Without any interval of a widget's own, every widget renders on every draw, as before.

Drawing every second still starts ccstatusline every second; the [render server](#render-server) is what makes that cheap.

The same menu controls these ccstatusline cache settings, saved with **Save & Exit** or `Ctrl+S`. They're ccstatusline's own settings, so they can be set before an install, or when Claude Code runs ccstatusline some other way, such as through a wrapper script:

| Setting | JSON key | Default | Range | Meaning of `0` |
| --- | --- | --- | --- | --- |
| Git Cache TTL | `gitCacheTtlSeconds` | 5 seconds | 0–60 seconds | Reuse output until `.git/HEAD` or `.git/index` modification times change; no age-based expiry, though a failed command is retried after 5 seconds |
| Custom Command Cache TTL | `customCommandCacheTtlSeconds` | 0 seconds | 0–60 seconds | Run commands on every render |
| Terminal Width Cache TTL | `terminalWidthCacheTtlSeconds` | 5 seconds | 0–300 seconds | Re-probe on every render, even after no width was found |

The Git Cache TTL is for output that depends on the index or your files, such as the status and change counts. Output that depends only on the repository's refs (its root, branch, ahead/behind counts and version tags) is kept for a minute instead, or with a TTL of `0` without an age limit, and read again as soon as a commit, push, fetch, tag, branch switch or change to the repository's own config changes it.

Git commands run on cache misses with a five-second timeout. Persistent caches are separate for each repository and working directory, so sessions in different subdirectories do not evict each other's results. The cache lifetime starts when each command finishes, including failed or timed-out commands. Calls are skipped when ccstatusline can determine that the directory is outside any repository. JJ commands also have a five-second timeout. A timed-out command follows the normal missing-data path for its widget.

### Status line empty in one folder but fine elsewhere

Claude Code only runs a custom `statusLine` command in a workspace whose trust dialog has been accepted (since Claude Code 2.1.51). Since 2.1.232, a git repository nested under an already-trusted parent folder no longer inherits that trust, and Claude Code does not always show the trust dialog again. In such a folder, ccstatusline is never invoked, so the status line renders as an empty row even though running `ccstatusline` by hand in the same folder works and other folders still show it.

To confirm, look up the project path in `~/.claude.json` under `projects` and check its `hasTrustDialogAccepted` value. Setting it to `true` (or accepting the trust dialog when Claude Code shows it) and starting a new session restores the status line.

### Skills always shows none

The Skills widget reads skill activity recorded by Claude Code hooks, which run your status line command with `--hook`. Saving the configuration adds them only when that command contains `ccstatusline`, since any other command may be another tool's script; the TUI says so when a save leaves them out. If your status line command is a wrapper script that runs ccstatusline, put `ccstatusline` in the script's name (for example `~/.claude/ccstatusline-wrapper.sh`), have it pass its arguments and input on (`ccstatusline "$@"`), and save again.

## Render Server

Claude Code starts its status line command afresh for every draw, and starting Node and loading ccstatusline is most of what a draw costs (see [docs/BENCHMARKS.md](BENCHMARKS.md)). `ccstatusline-client` draws through a ccstatusline that keeps running instead, so a draw costs a small client and the server's render without Node starting: a tenth of the CPU or less. On Linux with a C compiler (`cc`), the build compiles the client; elsewhere it is a shell script that uses `socat`. The compiled one leaves everything but the usual draw to that script, `dist/ccstatusline-client.sh`. The TUI's "Use existing local install" sets it up when `ccstatusline-client` is on PATH beside `ccstatusline`, and the client is the compiled one or `socat` is installed. To switch an install that runs `ccstatusline`, point Claude Code's status line at the client, with the same arguments as before.

```json
"statusLine": { "type": "command", "command": "ccstatusline-client", "padding": 0, "refreshInterval": 5 }
```

`just install` links `ccstatusline-client` beside `ccstatusline` in `~/.local/bin`; elsewhere, run `dist/ccstatusline-client` by its path.

- The first draw starts the server in the background and draws as `ccstatusline` would. So does any draw the server can't answer, and every draw of the shell script's when `socat` isn't installed (the compiled client still starts the server), so the status line never depends on the server.
- One server serves every session: each draw sends its working directory, environment, `--config` and its process id, and the server renders it as a new process would, one draw at a time. Where it has to look for the terminal's width (no `COLUMNS` from Claude Code, no `CCSTATUSLINE_WIDTH`), it looks above the client's process, as a new process would above its own. It listens on `~/.cache/ccstatusline/render/server.sock` (or `CCSTATUSLINE_SOCKET`), in a directory only you can open. A `CCSTATUSLINE_SOCKET` in an existing directory that other users can enter, such as `/tmp`, is turned down: every draw then runs `ccstatusline` itself, and `ccstatusline --serve` says why.
- A server busy with another session's draw (a slow custom command, a usage request on a slow network) gets `CCSTATUSLINE_CLIENT_TIMEOUT` seconds to answer, 2 by default; then the draw runs on its own, so one session's slow draw can't hold up the others.
- Each draw also sends when its client stops waiting. The server skips a draw whose client has stopped waiting by the time its turn comes, and when a draw is short of time, custom command and git widgets show their last output (each when the time left is under its median recent render plus 100 ms) and render again once the answer is written, so the next draw is fresh.
- `ccstatusline --serve-status` prints the running server's statistics: uptime, renders, mean and p95 render time, abandoned draws, client timeouts, stale widgets, the queue and the slowest widgets; `--json` prints them as JSON. Use them to tune `CCSTATUSLINE_CLIENT_TIMEOUT`.
- It exits after ten minutes without a draw, and after the next draw once ccstatusline has been rebuilt, so a new build takes over by itself. Changes to the settings show at the next draw, as before.
- Anything but a status line (the TUI, `--hook`) goes straight to `ccstatusline`.

## Usage Credentials and Cache

Usage API requests read credentials from the active Claude config directory's `.credentials.json` on Linux and Windows. On macOS, a custom `CLAUDE_CONFIG_DIR` selects its matching Keychain service first, then falls back only to that profile's credentials file. `CLAUDE_SECURESTORAGE_CONFIG_DIR`, when set, overrides the value used to select the Keychain service; an empty value selects the default service lookup. With the default service lookup, ccstatusline tries `Claude Code-credentials` by service name, then retries that service with the OS username if no OAuth token was found, then tries matching suffixed services and the credentials file. A successful service-only lookup still takes precedence; the username retry does not replace a stale but well-formed token.

Usage caches and backoff locks are stored separately for each effective Claude config directory, so profiles sharing a home do not replace each other's data or block each other's requests. File names use a hash of the resolved config directory, including for the default profile. The old shared `usage.json`, `usage.lock`, and `usage-credentials.lock` files are ignored and left untouched; after upgrading, each profile fills a new cache on its next lookup instead of migrating shared data or backoff deadlines.

The usage cache uses a fingerprint of the refresh token when available, falling back to the access token. Access-token rotation with an unchanged refresh token preserves fresh and stale usage snapshots, including during rate-limit backoff; a changed login fingerprint invalidates the old account's cache.

When a failed or backed-off request falls back to stale cache data, usage and reset values for windows whose reset time has passed are discarded. Other valid weekly or extra-usage fields remain available; widgets missing a required value use the current payload when available or their usual error/hidden state.

Claude Code sends the 5-hour and weekly percents with each of a session's API responses, and the usage widgets show those. In a session left idle they stay where its last response left them while other sessions or devices use up the limits. So once that response is more than three minutes old, the widgets also ask the usage API, through the shared cache above, and show its percent when the API sent it after that response, for the same window and no lower (or for the next window, once the session's has reset). A failed request leaves the session's own percents in place. An idle session only redraws when Claude Code reruns the status line, so set `refreshInterval` in its `statusLine` settings for this to show without a new prompt.

Each macOS Keychain command has a five-second timeout. If a command times out, ccstatusline skips all remaining Keychain probes for that lookup and tries the current profile’s credentials file. When no OAuth credentials are found, the lookup backs off for 30 seconds for that profile, so a newly signed-in account may take up to 30 seconds to appear. Usage cache files dated more than 180 seconds into the future are treated as stale.

Claude Account Email uses the same credentials to look up the account's email from `/api/oauth/profile`. The answer is cached per login fingerprint, so an access-token refresh does not repeat the request. A failed lookup is retried after 30 seconds, or after the `Retry-After` of a 429 response (five minutes without one). Each login has its own cache and backoff files. Concurrent lookups for the same login are coordinated, and a failure does not shorten an existing backoff deadline. Concurrent lookups for different logins retain both cached emails. Existing matching entries in the old shared email cache remain usable. If credentials exist but their email lookup fails or is backed off, the widget is hidden instead of showing an unverified previous account. Without OAuth credentials, it can still show `oauthAccount.emailAddress` from `.claude.json`. Cached email is used only for the current login fingerprint.

Today's extra usage spend has to stay with a login all day, but Claude Code saves a new refresh token, and so a new fingerprint, each time it refreshes the access token. So while a widget shows today's spend, ccstatusline also asks `/api/oauth/profile` which account and organization the credentials belong to, once per refresh token, and keeps the answers in `~/.cache/ccstatusline/usage-account.json`. A failed lookup is retried for that login after 30 seconds, or after the `Retry-After` of a 429 response, up to a day (five minutes without one); until it succeeds, the day's record is kept under the token fingerprint and starts over when the token changes.

### Proxy Settings

Usage and Claude Account Email requests to `api.anthropic.com`, Claude Status requests to `status.claude.com`, and the TUI's **Check for Updates** request to `registry.npmjs.org` honor uppercase `HTTPS_PROXY`. Both `NO_PROXY` and `no_proxy` supply exclusions; matching either variable sends the request directly.

Exclusions are separated by commas or whitespace and matched without regard to case. Use `*` for all hosts, a hostname such as `api.anthropic.com`, or a domain such as `anthropic.com`, `.anthropic.com`, or `*.anthropic.com` to match that domain and its subdomains. An optional `:443` suffix is supported; entries for other ports do not match these HTTPS requests.

Each request has a total five-second deadline, including the wait for a proxy to answer CONNECT. The usual stale-cache and error-display behavior applies when the deadline expires.

## Configuration Import and Export

The TUI main menu can move configurations between machines or preserve a backup:

- **Export Config** writes the current in-memory configuration to a JSON file, including edits that have not been saved to `settings.json` yet. The default destination is `~/ccstatusline-config.json`; parent directories are created as needed, and the export records the ccstatusline version that created it.
- **Import Config** reads a JSON file, validates it, migrates supported older formats, rejects files from newer schema versions, and shows the effective changes before anything is applied.

The import preview follows the highlighted action:

- **Replace All** replaces user-facing settings with the validated import and current defaults for omitted fields.
- **Merge** overlays only fields explicitly present in the imported file, preserving current values for omitted settings.

Both modes keep machine-local installation metadata and ignore schema/update metadata from the imported file. Applying an import updates only the TUI's working configuration; review the result, then choose **Save & Exit** or press `Ctrl+S` to persist it.

If the selected mode adds Custom Command shell commands that are not already in the current configuration, the preview lists each new command in full. Choosing **Replace All** or **Merge** then opens a confirmation with **Cancel** selected by default. Choose **Apply and run these commands** to accept, or Cancel/Escape to return to the preview. Imports without new commands apply immediately. Preview values, paths, and commands display control characters as `\uXXXX`, making them visible without executing terminal controls.

## Settings Recovery

If `settings.json` is unreadable or invalid, ccstatusline leaves the file unchanged, renders with built-in defaults for that run, and prepends an invalid-config warning badge to the status line. The TUI shows the same warning and asks for confirmation before either **Save & Exit** or `Ctrl+S` replaces the invalid file. Fix the JSON to preserve its contents, or confirm the save to replace it with the configuration currently shown in the TUI.

When a `settings.json` from an older ccstatusline is upgraded to the current format, the original is first copied beside it as `settings.json.v<N>.bak`, where `<N>` is the format version it was upgraded from (for example `settings.json.v1.bak`), with the original's permissions. This fork counts its own format changes in a separate `"forkVersion"` key, and a backup made before one of them names both, such as `settings.json.v4-f1.bak`; a file from before that key, at the fork's old version 5 or 6, is renumbered on its first load and backed up as `settings.json.v6.bak`. If that copy cannot be written, the file is left unchanged: the run uses the upgraded settings without saving them, and the next run tries the copy again, so the upgrade is saved once the folder is writable. Until then the TUI says so, and saving from it writes the copy first; if the copy still cannot be written, the save fails and the file stays as it was. An update message that comes with the upgrade waits until the upgrade is saved. A file without a `"version"` key is read as the original v1 format unless it also sets an option added after v1, such as `powerline`, `minimalistMode` or `gitCacheTtlSeconds`. Such a file loads as the current format and is not rewritten to add the version; if it is invalid, it gets the invalid-config warning and is left unchanged. Import Config reads these files the same way, so a merge applies every setting the file holds.

Installation also stops if Claude Code's own `settings.json` cannot be read or parsed, leaving that file unchanged and showing the error. Correct the file before trying the installation again.

On systems with POSIX file permissions, saving an existing ccstatusline settings file preserves restrictive permissions such as `0600`, including when saving through a symlink. Claude Code settings backups (`.bak` and `.orig`) are created with the source file's permissions, subject to the process umask.

## Block Timer Widget

The Block Timer widget helps you track your progress through Claude Code's 5-hour conversation blocks:

![Block Timer](https://raw.githubusercontent.com/sirmalloc/ccstatusline/main/screenshots/blockTimer.png)

**Display Modes:**
- **Time Display** - Shows elapsed time as "3hr 45m" (default)
- **Progress Bar** - Full width 32-character progress bar with percentage
- **Progress Bar (Short)** - Compact 16-character progress bar with percentage

**Features:**
- Prefers the reported usage reset time and falls back to transcript timestamps, ignoring sidechain and rejected-request rows
- Floors the transcript-derived block start time to the hour for consistent tracking
- Shows "Block: 3hr 45m" in normal mode or just "3hr 45m" in raw value mode
- Without an active block from the usage API or transcripts, shows the usage error (such as `[No credentials]`) or "Block: [Loading]", as Block Reset Timer does, and has no value for thresholds
- Progress bars show completion percentage (e.g., "[████████████████████████░░░░░░░░] 73.9%")
- Use **(p)** to cycle time/full bar/short bar, **(s)** for compact time mode, and **(v)** to invert fill in progress mode

## Raw Value Mode

Some widgets support "raw value" mode which displays just the value without a label:
- Normal: `Model: Claude 3.5 Sonnet` → Raw: `Claude 3.5 Sonnet`
- Normal: `Session: 2hr 15m` → Raw: `2hr 15m`
- Normal: `Block: 3hr 45m` → Raw: `3hr 45m`
- Normal: `Ctx: 18.6k` → Raw: `18.6k`

To keep a label but change it, select the widget and press `e` (`(e)dit label…`) instead. The label is replaced verbatim, so include any trailing space or colon yourself (e.g. `M ` renders `M Claude 3.5 Sonnet`); an empty label drops it, and Tab in the editor resets it to the default. Widgets whose label changes with their mode (e.g. `Ctx Used:`/`Ctx Left:`, or `Block:` vs `Block ` before a progress bar) use the one custom label in every mode, even one that matches the current mode's default. The editor row shows `(label: "M ")` while a custom label is set; `e` is hidden while raw value is on, since the label isn't rendered then.

## Number Formatting

Numeric widgets support three display styles without changing their underlying values:
- **Precise** (default) keeps the formatter's normal trailing zeros, such as `1.0M` or `$1.20`
- **Compact** removes insignificant trailing zeros while preserving real fractions, such as `1M` or `1.1M`
- **Whole** rounds the displayed value to zero decimal places, such as `1M`

Select a numeric widget in the line editor and press `.` to cycle its style. In **Global Overrides**, press `n` to set a style for all token, speed, percent, memory, or cost widgets; that per-type global setting takes precedence over individual widget styles. Advanced configurations can also set `numberFormat.decimals` from `0` to `6` on a widget or number type in `settings.json`; the style then controls whether those decimal places are retained, trimmed, or suppressed.

## Widget Width

A widget whose text changes length between renders (a cost gaining a digit, a widget that appears and disappears) moves everything after it along the line. `W` in the line editor opens the selected widget's width options, which work in regular and Powerline rendering:

- **Minimum width** pads the widget to at least that many columns.
- **Sticky width** pads it to the widest it has been in this session lately. A sticky widget keeps its widest width for the **Sticky Width Hold** (5 minutes by default; under **Configure Status Line**, or `stickyWidthSeconds` in `settings.json`, 0-3600; `0` holds nothing, so the widget follows its current width, unlike Git Cache TTL, where `0` caches until the repo changes), then shrinks to what it shows now. Widths are kept in `~/.cache/ccstatusline/sticky-widths/`, one file per session; the TUI preview has no session, so it shows sticky widgets at their natural width.
- **Padding goes** after the text (left-aligned), before it (right-aligned, which lines numbers up on their last digit), or on both sides (centered; an odd blank goes after the text).
- **Maximum width** cuts longer text, with `...` at the end, at the start, or with no marker. A minimum above the maximum is capped by it. Git Branch, Git Root Dir and Custom Command set their maximum with their own `w` key, which cuts only their name or output.

A widget with a minimum or sticky width keeps its space as blanks while it shows nothing, separators and background included, so what follows stays put. In `settings.json` the options are `minWidth`, `stickyWidth`, `widthAlign` (`left`, `center` or `right`), `maxWidth` and `ellipsis` (`end`, `start` or `none`) on the widget.

## Threshold Colors

A numeric widget can take its color from its own number: Context % green under 50, yellow from 50, red from 80. `T` (Shift+T) in the line editor opens the selected widget's thresholds; it offers them for every widget that shows one number (context and usage percentages, cache hit rate and cache counts, costs, speeds, token counts, timers, compaction count, git counts and others), and an item list entry with them says `(thresholds: 0 50 80)`.

- Each **stop** is a value and a color: from that value up to the next stop, the widget shows that color; below the first stop it shows the first stop's. Values are what the widget shows: a percentage as 0-100 (after any used/left flip), dollars, tokens, tokens per second, minutes for timers (the bar's percentage in their bar modes; seconds for Cache Timer), a count.
- **Between stops** is `steps` (hard changes at each stop) or `blend`, which shades smoothly from one stop's color to the next at 256 colors and truecolor; 16 colors keep the steps. A blend turns around the color wheel the short way and keeps the colors' strength, so blue to yellow passes through cyan and green rather than gray.
- Keys: `↑/↓` select a stop, `←/→` cycle its color, digits type its value (the first digit replaces it), `a` add a stop, `d` delete one, `b` steps or blend, `p` load the widget's preset, `x` clear them all, `Enter` save, `Esc` cancel. Saving with no stops turns thresholds off.
- **Presets**, offered when a widget has no stops yet: used percentages (Context %, Context % usable, Context Bar, Block/Weekly/Spend Limit Usage, Block Forecast, Extra Usage %) start at green 0, yellow 50, red 80, and flip to red 0, yellow 20, green 50 when they count what is left. Cache Hit Rate starts at red 0, yellow 20, green 80. The limit timers (Block, Weekly and Weekly Fable Limit Timer) count minutes left: red 0, yellow 30, green 60. Cache Timer counts the seconds its countdown shows (0 once cold, none while HOT): red 0, yellow 60, green 120. Test Progress counts failed tests (a failed run counts at least 1, even with no test failing): green 0, red 1. Cache Misses counts the misses its mode shows: green 0, yellow 4, red 7. Other widgets start empty: their good and bad values depend on your plan and habits.
- Thresholds are off until set, so a widget keeps its own color otherwise. A threshold color replaces the widget's color, label included, and stands over a Powerline theme's; the global foreground override still wins. A widget with no number to show (no data yet) keeps its own color.

In `settings.json` they are `metadata.thresholds`, comma-separated `value:color` pairs such as `"0:green,50:yellow,80:red"` (any color name, `hex:RRGGBB` or `ansi256:N`), and `metadata.thresholdBlend: "true"`.

## Progress Bars

Every bar (Context Bar, the Context % and usage widgets in their bar modes, the reset timers, Test Progress) is drawn the same way. A widget's `p` mode still picks the bar's length, brackets and the text beside it (Test Progress sets these with `b`, `w`, `n` and `s` instead, and its `p` is part colors); the style picks the glyphs:

| Style | Look | Style | Look |
| --- | --- | --- | --- |
| `block` | `█████░░░░░` | `smooth` | `████▌░░░░░` (eighths of a cell) |
| `half` | `▄▄▄▄▄▁▁▁▁▁` | `dots` | `●●●●●○○○○○` |
| `thin` | `▂▂▂▂▂▁▁▁▁▁` | `squares` | `■■■■■□□□□□` |
| `line` | `━━━━━─────` | `braille` | `⣿⣿⣿⣿⣿⣀⣀⣀⣀⣀` |
| `shaded` | `▓▓▓▓▓░░░░░` | `ascii` | `#####-----` |

- **Gradient** colors the filled cells by where they sit in the bar: `traffic` runs green, yellow, red, so a fuller bar reaches redder cells. Any [gradient preset](#gradient-colors) name works too (`ocean`, `sunset`, `fire`, `ice`, `forest`, `aurora`, `candy`, `neon`, `viridis`, `magma`, `heat` and `mono` were made for bars), or your own stops: `x` on the Gradient row takes two or more hex colors split by commas or dashes, such as `#22c55e,#eab308,#ef4444`. It needs 256 colors or more, and is drawn in 24-bit color at the truecolor level; the text after the bar keeps the widget's color.
- **Reverse** runs the gradient from its last color to its first, so `traffic` goes red to green.
- **Animate** moves the bar, but only while it is moving: for 30 seconds after its value changes (Test Progress: while a run goes). `shimmer` sweeps a bright cell along the filled part and wraps around, `bounce` sweeps it back and forth, `pulse` brightens and dims the whole filled part, `flow` scrolls the gradient's colors along it (a shimmer without a gradient), and `edge` flashes the leading filled cell. The bar moves only when Claude Code draws the status line again, so it moves one step each time it is drawn: the [refresh interval](#claude-code-status-line-settings) sets how often it moves. Each run of ccstatusline costs about 0.15 seconds of CPU, mostly Node starting up, so a 1-second interval keeps about 15% of a core busy for each open session; the [render server](#render-server) cuts that to a fifth or less. The editor's preview and the bar style editor's sample move as the status line would, a step every refresh interval.
- **Speed** sets how far an animation moves each time the bar is drawn: `slow` a step every other draw, `normal` one step, `fast` two.
- **Sample width** in the bar style editor tries the look at another width (4 to 60 cells); it isn't saved. The sample is the widget itself with its own bar, or a plain bar when the widget's current mode draws none.
- **Highlight** is the color the animations brighten toward: white unless chosen, from a few presets or any hex color with `x`. At 16 colors it stays bright white.

`B` (Shift+B) in the line editor sets them for one widget, where `inherit` takes the global choice; Global Overrides `(r)` sets them for every bar. Without either, each mode keeps the look it always had. In `settings.json` the global values are `barStyle`, `barGradient`, `barReverse`, `barAnimate` (an animation name; `true` is `shimmer`) and `barHighlight` (`RRGGBB`) and `barSpeed` (`slow`, `normal` or `fast`), and a widget's are `metadata.barStyle`, `metadata.barGradient` (`off` turns a global gradient off), `metadata.barReverse`, `metadata.barAnimate` (an animation name, or `false`) and `metadata.barHighlight` and `metadata.barSpeed`.

## Widget Editor Keybinds

Common controls in the line editor:
- `↑/↓` or `j/k` select widget
- `←/→` open the type picker for the selected widget
- navigation wraps at list boundaries, including move/reorder mode
- `a` add widget via the picker
- `i` insert widget via the picker
- `y` clone the selected widget
- `Enter` enter/exit move mode
- `d` delete selected widget
- `c` clear the current line
- `Space` cycle a manual separator character
- `r` toggle raw value (supported widgets)
- `e` edit the label shown before the value when raw value is off (labeled widgets)
- `.` cycle precise/compact/whole number formatting (supported widgets)
- `m` cycle merge mode (`off` → `merge` → `merge no padding`); on the last widget, clear an existing merge. A merge joins the widget to the next one. When the next one renders nothing (a widget hidden at zero or without data), the merge carries on past it only if that widget is merged onward too; otherwise it ends there, and the usual separator follows
- `x` exclude the selected widget and the rest of its line from shared Powerline column widths (shown only when Powerline auto-alignment is enabled)
- `W` (Shift+W) set the widget's width options; see [Widget Width](#widget-width)
- `R` (Shift+R) set how often the widget refreshes, and whether it also refreshes on activity; see [Refresh Intervals](#refresh-intervals)
- `B` (Shift+B) on a widget with a bar, set its bar style, gradient and animation; see [Progress Bars](#progress-bars)
- `T` (Shift+T) on a numeric widget, set threshold colors that follow its number; see [Threshold Colors](#threshold-colors)
- `Esc` go back

Widget picker:
- type to search categories and widgets
- supports substring, initialism, and fuzzy matching
- previews the highlighted widget in place for add, insert, and type changes; `Enter` applies the previewed choice, while cancelling discards it
- scrolls long lists around the selection, with counts of entries above and below the visible list
- `↑/↓` change selection, `Enter` continue/apply, `Esc` clear search/back/cancel

Text editors use a blinking bar cursor so trailing spaces remain visible. Label edits update the status-line preview as you type; `Enter` accepts them and `Esc` discards them.

The keybind footer in the TUI only shows shortcuts that apply to the currently selected widget. Plain-letter shortcuts ignore Ctrl and Alt/Option modifiers, so combinations such as `Ctrl+S` do not also trigger the letter action.

All bar widgets offer a 16-cell **line bar** mode using `━` for filled cells and `─` for empty cells, with no brackets and the widget's numeric values alongside it. It is the last mode before the `p` cycle returns to its starting mode. Fill inversion and time cursors remain available on widgets that support them. Existing modes retain their appearance.

Widget-specific shortcuts:
- **Thinking Effort**: `b` cycles brackets (`off` → `()` → `[]` → `{}` → `<>`); `l` opens level colors. In that editor, Space toggles colors, ↑/↓ selects a level or brackets, ←/→ changes its color or bracket color mode, `x` enters a hex or 0–255 color, and `d` restores default colors. Enter saves and Escape cancels. Brackets can match the effort color or keep the widget color; the label, `default`, and unknown levels keep the widget color.
- **Remote Control Status**: `e` edits the label in `label-check` and `label-mark` formats when raw value is off. The override is shared by these two formats; Tab in the label editor restores `remote `.
- **Glyph widgets** (Git Branch, Git Worktree, Git Worktree Mode, Git Staged, Git Unstaged, Git Untracked, Git Conflicts, Git Ahead/Behind, Git Status, Git Changes, Git Insertions, Git Deletions, Git Clean Status, Git Is Fork, JJ Revision, JJ Bookmarks, JJ Workspace, JJ Changes, JJ Insertions, JJ Deletions, Session Lines Changed, Remote Control Status with Nerd Font icons): `g` set custom glyphs for the widget's symbols; Backspace in the editor renders without one, Shift+Tab toggles every symbol between none and default, and multi-symbol widgets (Ahead/Behind, Status, Conflicts, Changes, Clean Status, Remote Control Status on/off) edit each part in one list
- **Git Branch**: `l` toggle clickable branch links (GitHub, GitLab, self-hosted), `f` toggle fish-style abbreviation, `w` set a maximum visible width (blank removes the limit), `p` the dotbare color
- **Git Ahead/Behind**: `g` the glyphs, `p` the dotbare color
- **Git Worktree**: `f` toggle fish-style abbreviation
- **Git Root Dir**: `l` cycle IDE links (`off` → `VS Code` → `Cursor` → `Zed`), `w` set a maximum visible width (blank removes the limit), `s` cycle the subproject format, `p` part colors. Below the root, the nearest directory with its own `CLAUDE.md` or `.claude/CLAUDE.md` is added in parentheses, as in `.shell (todo-progress)`, also from deeper inside it; the root's own CLAUDE.md doesn't count. `s` cycles `root (sub)`, the subfolder alone (`todo-progress`) and off. `p` colors the repo's root name (the widget's color by default), the dotbare name (bright yellow) and the subfolder (bright cyan). A maximum width cuts the whole text, and IDE links still open the root. In a directory tracked by [dotbare](https://github.com/kazhala/dotbare), outside any git repo, it shows the project's name instead of the no-git placeholder: the nearest parent with a `VERSION`, else the config directory (`~/.config/NAME` or `~/.NAME`). That name is bright yellow, to set it apart from a repo; `p` changes it (a `metadata.dotbareColor` from before 2.26 still counts). It reads `DOTBARE_DIR` (default `~/.cfg`) and `DOTBARE_TREE` (default `~`), and a global foreground override still wins.
- **Git PR**: `s` toggle review status, `t` toggle title (renders "MR" for GitLab origins)
- **Git remote widgets** (`Git Origin*` / `Git Upstream*`): `l` toggle clickable repo links
- **Git Origin Owner/Repo**: `o` show only the owner when the repo is a fork
- **Git Conflicts**: `z` toggles how a visible conflict-free tree renders (`⚠0` or the clean glyph; the tree shows only with the `zero` hide state unchecked); `g` edits the conflict and clean glyphs
- **Context % widgets**: `u` toggle used vs remaining display, `p` cycle percentage/short bar/short bar only/line bar
- **Session Cost Rate**: `t` switch between active time (how long Claude spent working, the default) and clock time (the whole session)
- **Block Usage / Weekly Usage / Weekly Sonnet Usage / Weekly Opus Usage / Weekly Fable Usage / Spend Limit Usage / Extra Usage Utilization**: `p` cycle percentage/full bar/medium bar/short bar/short bar only/line bar and `u` switch between used and remaining percentage in every display mode. The editor row labels the current direction as `used` or `remaining`, while the `u` helper names the direction it will switch to. Block and weekly usage widgets use `t` to toggle the time cursor in bar modes.
- **Spend Limit Amount**: `p` toggle the limit's period suffix (`$500.00/mo`)
- **Extra Usage Daily Budget**: `w` toggle counting weekdays only (Saturday and Sunday, UTC, are skipped; today always counts)
- **Block Forecast**: `u` switch between projected used and remaining percentage
- **Block Limit Timer / Weekly Limit Timer / Weekly Fable Limit Timer**: `s` toggle compact time
- **Block Timer**: `p` cycle time/full bar/medium bar/short bar/short bar only/line bar, `s` toggle compact time, `v` invert fill in progress mode
- **Block Reset Timer**: `p` cycle time/full bar/medium bar/short bar/short bar only/line bar, `s` toggle compact time/date, `t` toggle exact reset date/time, `f` toggle 12/24-hour display in date mode, `z` edit timezone in date mode, `l` edit locale in date mode, `v` invert fill in progress mode
- **Weekly Reset Timer / Spend Limit Reset Timer**: `p` cycle time/full bar/medium bar/short bar/short bar only/line bar, `s` toggle compact time/date, `t` toggle exact reset date/time, `o` toggle hours-only in time mode, `f` toggle 12/24-hour display in date mode, `z` edit timezone in date mode, `l` edit locale in date mode, `v` invert fill in progress mode
- **Context Bar**: `p` cycle medium/full/short/line progress bar; `l` cycle labels between full, percent, tokens and none, independently of the bar
- **Compaction Counter**: `v` cycle value (count/auto/manual/unknown/reclaimed), `f` cycle format, `n` toggle Nerd Font icon in icon mode, `s` toggle trigger split (auto/manual/unknown), `t` toggle tokens reclaimed
- **Cache widgets** (Cache Hit Rate, Cache Read, Cache Write): `t` toggle turn/session scope; Cache Hit Rate in the session scope: `s` toggle between Claude Code's reported hit ratio and the transcript totals
- **Model**: `s` cycle the context suffix between strip (`Opus 4.6`), short (`Opus 4.6 1M`) and full (`Opus 4.6 (1M context)`)
- **Cache Misses**: `f` cycle the count between total, unexpected and causes
- **Cache Timer**: `t` cycle the fallback 5-minute/1-hour TTL (reported `5m`/`1h` takes precedence), `s` toggle compact time, `g` customize the working/fresh/draining/urgent/cold glyphs; Backspace in the glyph editor renders that state without one
- **Sandbox Status**: `f` cycle glyph/text/word format, `n` toggle Nerd Font lock icons in glyph mode
- **Claude Status**: `h` toggle the 48-hour incident-history strip, `l` toggle the link to the status page
- **Voice Status**: `f` cycle format, `n` toggle Nerd Font microphone icons
- **Fast Mode**: `f` cycle format, `n` toggle Nerd Font lightning icons
- **Test Progress**: `b` cycle the bar (off, while running, always), `w` bar width, `n` bar without counts, `s` bar brackets (the last three while a bar is on), `t` cycle the time since (`12m ago`, `12m`, none), `l` toggle the layout part, `p` part colors (↑↓ part, ←→ color, Space on/off, `x` custom color, `d` defaults), `F` the fields shown with and without a run going
- **Test Notify**: `f` cycle the format (icon and word, icon, word), `s` parentheses around the word, `g` icon of each status, `p` part colors
- **Project Version**: `f` cycle `version` / `version-source`, `s` cycle the source (`auto` → `manifest` → `tag`), `t` toggle the `+N` commits since the tag, `u` toggle the `*` unreleased mark, `p` their colors
- **SSH Connection**: `f` cycle format, `n` toggle the Nerd Font SSH icon, `g` replace that icon (Backspace leaves it out)
- **Current Working Dir**: `l` cycle links (`off` → file manager → VS Code → Cursor → Zed; off by default), `h` home abbreviation, `s` segment editor, `f` fish-style path, `g` optional leading glyph (off by default; pair with raw value to replace the `cwd:` label with the glyph)
- **Skills**: `v` cycle view mode, `l` edit list limit in list mode
- **Input Speed / Output Speed / Total Speed**: `w` edit the rolling window in seconds
- **Custom Text / Custom Symbol**: `e` edit text or symbol
- **Custom Command**: `e` command, `w` max width, `t` timeout, `p` preserve ANSI colors
- **Link**: `u` URL, `e` link text
- **Vim Mode**: `f` cycle format, `n` toggle Nerd Font icons

## Hiding Widgets Conditionally

Widgets that can hide themselves share a single `h` (`(h)ide…`) keybind in the
line editor. It opens a checklist of the hideable states the selected widget
supports; toggle entries with `Space` and confirm with `Enter`. Enabled states
appear in the editor as `(hide: no-git, zero)`.

Supported states by widget family:
- **Git widgets** (the remote and fork widgets included): `no-git` hides the `(no git)` placeholder outside a repo (Git Branch and Git Worktree show it after their glyph)
- **Git count widgets** (`Git Changes`, `Git Insertions`, `Git Deletions`, `Git Staged/Unstaged/Untracked Files`, `Git Conflicts`): `zero` hides the widget while its count is zero
- **Git Conflicts**: `zero` is enabled by default, so a conflict-free tree shows nothing; uncheck it to show `⚠0` or the clean glyph
- **JJ widgets**: `no-jj` hides the `(no jj)` placeholder outside a jj repo, and the placeholder a widget shows when its jj command fails (JJ Bookmarks, JJ Revision and JJ Workspace show it after their glyph)
- **Git Origin widgets**: `no-remote` hides the `(no remote)` placeholder
- **Git Upstream widgets / Git Ahead/Behind**: `no-upstream` hides the `(no upstream)` placeholder
- **Git Ahead/Behind**: `zero` hides `↑0↓0` when the branch is not diverged (enabled by default; uncheck it to show zeros)
- **Git PR** (rendered as "MR" for GitLab origins): `no-data` hides the `(no PR)` placeholder, `status` and `title` hide those segments of the PR display
- **Git CI Status**: `no-data` hides the `-` placeholder when neither the branch's pull request nor its pushed commit has CI jobs
- **Git Is Fork**: `not-fork` hides the widget when the repo is not a fork (on by default; off, it shows `(no fork)`, raw value `false`)
- **Token widgets**: `zero` hides `0` token counts at session start
- **Session Cost**: `zero` hides `$0.00`
- **Session Lines Changed**: `zero` hides `(+0,-0)`
- **Session Clock**: `zero` hides durations under one minute
- **Block Timer**: `no-data` hides the `[Loading]` placeholder and the usage-error placeholders when no block is active
- **Block Reset Timer / Weekly Reset Timer**: `no-data` hides both the `[Loading]` placeholder and the usage-error placeholders while no reset window is available
- **Block Reset Timer**: `estimated` hides the timer when its reset time is estimated from local transcripts instead of reported by the status payload or usage API. Reported reset times remain visible. Enable both `estimated` and `no-data` to also hide placeholders when no estimate is available; transcript estimates remain visible by default.
- **Block Reset Timer**: `under-limit` hides the timer until the 5-hour block's usage reaches 100%, so the reset countdown appears only once the block's limit is hit. It reads the block's raw percent from the usage API, so a usage percent shown as `100%` after rounding 99.7% still counts as under the limit. The status payload's percent comes from that session's last response and stops moving while the session sits idle, so it's used only when the API can't be reached. The API's answer is cached for 3 minutes and shared by every session. A cached answer from a block that has already reset (the cache outliving the reset, or the API failing since) is ignored, and the payload's percent stands in until a fresh one arrives.
- **Block Usage**: `at-limit` hides the percent once the 5-hour block's usage reaches 100%, by the same check as Block Reset Timer's `under-limit`, so with both on the reset countdown takes the percent's place at the limit, in the same render. With `under-limit` on, the timer appears only there, so a label like `5h reset ` (set with `e`) keeps the 5h label in front of the countdown
- **Input/Output/Total Speed**: `no-data` hides the `—` placeholder when no speed data exists
- **Output Style**: `default-value` hides the widget when the style is `default`
- **Fast Mode**: `off` hides the widget when fast mode is disabled; a missing `fast_mode` field always hides it
- **Project Version**: `none` hides the widget where no version is found (on by default; off, it shows `(no version)`)
- **Remote Control Status**: `off` hides the widget while remote control is detached, so it shows presence only (off by default)
- **Compaction Counter**: `zero` hides the counter before any compaction occurs
- **Turns Until Compaction**: `far` hides estimates of more than 20 turns (off by default)
- **Skills**: `empty` hides the widget before any skill is used
- **Extra Usage widgets**: `disabled` hides the `n/a` display when extra usage is off, `no-data` hides the error placeholder when usage data is unavailable
- **Block / Weekly / Weekly Sonnet / Weekly Opus / Weekly Fable Usage**: `no-data` hides the error placeholder (`[No credentials]`, `[Timeout]`, `[Rate limited]`, `[API Error]`, `[Parse Error]`) when usage data is unavailable
- **Cache widgets** (`Cache Hit Rate`, `Cache Read`, `Cache Write`, `Cache Timer`): `empty` hides the widget when there is no cache activity, and on Cache Timer when neither usable reported cache state nor a transcript cache anchor is available
- **Cache Misses / Cache Miss Tokens**: `zero` hides the widget while the session has no prompt cache misses (on Cache Misses in unexpected mode, no unexpected ones)
- **Custom Text / Custom Symbol**: `merge-target-hidden` hides the item when the widget it is merged with renders nothing, so icon prefixes/suffixes disappear together with their widget. When that widget keeps its space anyway (a minimum or sticky width), the icon's columns stay as blanks too

In `settings.json`, the enabled states are stored as a comma-separated list in
the item's metadata, e.g. `"metadata": { "hide": "no-git,zero" }`. An empty
list (`"hide": ""`) opts out of default-enabled states such as Git
Ahead/Behind's `zero`. Configs from older versions that used per-widget
boolean keys (`hideNoGit`, `hideNoJj`, `hideNoRemote`, `hideZero`,
`hideWhenEmpty`, `hideIfDisabled`, `hideStatus`, `hideTitle`,
`hideWhenNotFork`) are converted to the unified key automatically by the
settings migration on first load. `hideNoRemote` and `hideWhenNotFork` also
turn on `no-git`, since those widgets used to hide outside a repo through them.
A `hideWhenNotFork` switched off (`"false"`) becomes an empty list, so Git Is
Fork keeps showing in a repository that is not a fork.
After that, downgrading to an older
ccstatusline keeps the config readable, but older versions ignore the `hide`
key, so previously hidden placeholders show again until you upgrade back.

## Custom Widgets

### Custom Text Widget

Add static text to your status line. Perfect for:
- Project identifiers
- Environment indicators (dev/prod)
- Personal labels or reminders

### Custom Symbol Widget

Add a single symbol or emoji to your status line when you want a compact visual marker:
- Nerd Font or Powerline-friendly glyphs
- Status markers like `●`, `✓`, or `⚠`
- Emoji shorthand for environments, workflows, or attention cues

### Custom Command Widget

Execute shell commands and display their output dynamically:

- Runs whenever Claude Code updates the status line by default; optionally reuse output with **Custom Command Cache TTL** under **Configure Status Line** (`customCommandCacheTtlSeconds`, `0-60` seconds, default `0`)
- Receives the full Claude Code JSON data via stdin (model info, session ID, transcript path, etc.)
- Also includes `terminal_width` — the width the status line is laid out in, added by ccstatusline: the detected terminal width less its 5 columns of padding, and no more than the [maximum line width](#maximum-line-width) (the maximum alone when the terminal's width can't be determined; omitted when neither is known) — so scripts can adapt their output to the available space
- Displays command output inline in your status line
- Configurable timeout (default: 1000ms)
- Optional max-width truncation
- Optional ANSI color preservation (`preserve colors`)
- Examples:
  - `pwd | xargs basename` - Show current directory name
  - `node -v` - Display Node.js version
  - `git rev-parse --short HEAD` - Show current commit hash
  - `date +%H:%M` - Display current time
  - `curl -s wttr.in?format="%t"` - Show current temperature
  - `npx -y ccusage@latest statusline` - Display Claude usage metrics (set timeout: 5000ms)
  - `cc-session-num` - Show current session rank (`#1`, `#2`, …) from [ccsessions](https://github.com/treebird7/ccsessions)

With caching enabled, both output and failure markers are reused until the TTL expires. Entries are separated by command, working directory, session ID, terminal width, and timeout. Other stdin changes, such as token counts, do not invalidate an entry, so choose a TTL that suits how often the output needs to change. Without a session ID, reuse is limited to the current process. TUI previews show a command placeholder without executing it.

> ⚠️ **Important:** Commands should complete quickly to avoid delays. Long-running commands are terminated at the configured timeout, and inherited output pipes cannot keep capture waiting indefinitely after that deadline. On Linux/macOS, timeout termination targets the command's process group; on Windows, it targets the shell process. If you're not seeing output from your custom command, try increasing the timeout value (press 't' in the editor).

Rendered widget output filters terminal controls such as clipboard writes, title changes, cursor movement, and screen clearing. Tabs print as single spaces. With **preserve colors** enabled, ANSI styling and OSC 8 hyperlinks remain supported, including their 8-bit control forms; the widget's background, bold and dim are restored after each reset in the command's output, in both plain and Powerline mode.

Output capture is limited to 1 MiB; exceeding it displays `[Error]`. Successful output is limited to 16,384 characters before color handling and optional max-width truncation.

> 💡 **Tip:** Custom commands can be other Claude Code compatible status line formatters. They receive the same JSON via stdin that `ccstatusline` receives from Claude Code (augmented with a `terminal_width` field), allowing you to chain or combine multiple status line tools.

### Link Widget

Create clickable links in terminals that support OSC 8 hyperlinks:
- `metadata.url` - target URL (http/https)
- `metadata.text` - optional display text (defaults to URL)
- Falls back to plain text when URL is missing or unsupported

## Integration Example: ccusage

[ccusage](https://github.com/ryoppippi/ccusage) is a tool that tracks and displays Claude Code usage metrics. You can integrate it directly into your status line:

1. Add a Custom Command widget
2. Set command: `npx -y ccusage@latest statusline`
3. Set timeout: `5000` (5 seconds for initial download)
4. Enable "preserve colors" to keep ccusage's color formatting

![ccusage integration](https://raw.githubusercontent.com/sirmalloc/ccstatusline/main/screenshots/ccusage.png)

> 📄 **How it works:** The command receives Claude Code's JSON data via stdin, allowing ccusage to access session information, model details, and transcript data for accurate usage tracking.

## Integration Example: AIWatch

[AIWatch](https://ai-watch.dev) monitors the live status of 30+ AI APIs and apps (Claude, GPT, Gemini, …). Surfacing it in your status line answers "is Claude slow because of me, or because the API is degraded?" without leaving the terminal.

1. Add a Custom Command widget
2. Set command:

   ```bash
   ( curl -sf --max-time 2 https://ai-watch.dev/api/status/cached | jq -r '[.services[] | select(.status != "operational") | "🔴 " + .name] | .[0:3] | join(" ")' ) 2>/dev/null || true
   ```

3. Set timeout: `2000` (the `curl` itself caps at 2s; the outer `|| true` keeps the widget silent on any failure)
4. Leave "preserve colors" off — the output is a plain emoji + name list

When every tracked service is operational the command prints nothing, so the widget renders empty and manual separators collapse around it. The endpoint is JSON, CORS-enabled, and served with a ~5-minute cache.

> 📄 **Variants:** See [ai-watch.dev/#statusline](https://ai-watch.dev/#statusline) for count-only, compact, provider-scoped, and clickable OSC 8 link presets.

## Integration Example: ccsessions

[ccsessions](https://github.com/treebird7/ccsessions) is a CLI session manager for Claude Code. Its companion script `cc-session-num` shows the current session's rank (`#1`, `#2`, …) matched against the same mtime-sorted list that `ccsessions` uses.

1. Install `cc-session-num`:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/treebird7/ccsessions/main/cc-session-num \
     -o ~/.local/bin/cc-session-num && chmod +x ~/.local/bin/cc-session-num
   ```

2. Add a Custom Command widget
3. Set command: `cc-session-num`
4. Leave timeout at default (the script reads `~/.claude/projects/` locally and returns in milliseconds)

The widget renders nothing when the current session isn't found, so manual separators collapse around it cleanly.

> 📄 **How it works:** `cc-session-num` reads `CLAUDE_CODE_SESSION_ID` from the environment (set by Claude Code), then ranks `~/.claude/projects/*/*.jsonl` files by modification time — the same sort order `ccsessions` uses — and prints the matching position.

## Smart Truncation

When terminal width is detected, status lines automatically truncate with ellipsis (`...`) if they exceed the available width, preventing line wrapping.
Truncation is ANSI/OSC-aware, so preserved color output and OSC 8 hyperlinks remain well-formed.
