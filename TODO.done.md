# Finished items

Moved here from TODO.md by `todo-status --rotate`, under the same sections. Nothing here is open.

## 1. Fork features and fixes (2026-11 to 2026-12)

- [x] **--test-view: test-progress's side, bottom and next.** (p3) [feature] (done 2026-12-02 18:51) Done in 2.21.0: the
  modes, and setting them through `test-progress layout` when it is installed.

- [x] **Fix eslint-plugin-import crash on ESLint 10.** (p2) [chore] (done 2026-11-04 01:51) `import/order` threw `sourceCode.getTokenOrCommentAfter is not a function` whenever it reported a violation, which hid real lint errors. Resolved by the move to eslint-plugin-import-x: a deliberate misordered import now reports `import-x/order` errors cleanly (checked 2026-11-03).

- [x] **Stabilize flaky TUI tests.** (p2) [test] (done 2026-11-04 01:51) The lost keypresses were a real bug: List took its own reported position back through initialSelection after a newer keypress and jumped back. Fixed in List with a regression test, and the ItemsEditor and ColorMenu tests now wait for each key's visible effect instead of a fixed flushInk() delay. The test helper also waits 10 event-loop turns instead of 2 after each frame, because the dev-reload tests pressed ctrl+r before the position reached App. The full suite ran clean 3 of 3 times under load (2026-11-04). TerminalWidthMenu's test went away with the upstream merge.

- [x] **Fix fetchUsageData test timeout.** (p2) [test] (done 2026-11-04 01:51) "preserves root errors within a process" makes 10 probe runs, each spawning a subprocess, and needs about 5.4s alone, so it hit the 5s default; "keeps alternating failure deadlines" hit it too under load. The whole file now has a 30s limit.

- [x] **Explore width options to stop the line jumping around.** (p2) [feature] (done 2026-12-02 15:32) Per line or per widget: reserve a placeholder width even when a widget is empty; cap a widget's width and truncate with an ellipsis at the start or the end; let widgets right-align, either by giving a line min/max widths or by measuring every line and padding them all to the widest one. Check what powerline autoAlign, maxWidth and flex separators already cover before adding new settings. Upstream removed the Terminal Width options in #765 (lines now always use the full width minus 5), so flexMode and compactThreshold in existing settings are ignored; a replacement for full-until-compact belongs here if it is missed. Upstream PRs to weigh first (open 2026-11-27): #829 per-line auto-align widths, #828 Wrap to Fit (widgets wrap onto extra rows; refs #498).

- [x] **Threshold colors for numeric widgets.** (p2) [feature] (done 2026-12-03 00:22) Optional per-widget color stops on the widget's number, e.g. cache hit rate >80% green, 20-80% yellow, <20% red. Offer hard steps and a smooth blend between the stop colors, built at the active color level (ansi256 or truecolor; plain steps at ansi16). Decide the config shape (a list of {value, color} stops in metadata?), which widgets opt in (anything with supportsNumberFormat is a start), whether higher is better or worse per widget (context % wants the reverse of cache hit), and how it interacts with global FG overrides and themes. Upstream overlap (open 2026-11-27): PR #818 truecolor gradients for progress bars with colorblind-safe presets, issues #581 (usage bars by level), #363 (context %), #467 (extra usage budget).

- [x] **Quit with q on the main menu.** (p2) [feature] (done 2026-11-04 01:51) Exits straight away with nothing unsaved; with unsaved changes it prompts to save, discard or keep editing.

- [x] **Make Git Root Dir work with dotbare.** (p2) [feature] (done 2026-11-04 02:07) Outside any git repo, a directory tracked by the dotbare repo shows its project name, in brightYellow or `metadata.dotbareColor`. There is no TUI setting for the color yet.

- [x] **Session Lines Changed widget.** (p2) [feature] (done 2026-11-28 03:16) Show cost.total_lines_added / total_lines_removed from the status JSON (already parsed in StatusJSON.ts, no widget uses them). Unlike Git Insertions/Deletions, this counts what Claude changed this session, not the working-tree diff.

- [x] **Usage Pace widget.** (p2) [feature] (done 2026-11-04 01:51) Covered by upstream's Block Forecast, Block Limit Timer, Weekly Limit Timer and Weekly Fable Limit Timer, which arrived in the 2026-11-03 merge. Original idea: project when the 5h (and weekly) limit runs out at the current rate from usage % and time elapsed in the window, e.g. "limit in ~1h20m" or "on pace". The usage API only reports percentages, so it projects time, not tokens.

- [x] **API Time Share widget.** (p3) [feature] (done 2026-12-02 15:08) Share of session time spent waiting on the model: cost.total_api_duration_ms / total_duration_ms. SessionCostRate reads both but nothing shows the ratio.

- [x] **Show the Test Progress widget's run age.** (p3) [feature] (done 2026-12-02 15:08) A finished run's ✓/✗ stays on the status line however old it is. Consider dimming it, or adding how long ago it ended (end ts), after some age, or a hide state for runs older than N minutes.

- [x] **Turns Until Compaction widget.** (p2) [feature] (done 2026-11-28 06:09) Estimate how many turns are left before auto-compact from the average context growth of the last few turns (transcript) and the room left under the usable window, e.g. "~6 turns to compact". Earlier warning than a percentage.

- [x] **Last Turn Cost widget.** (p3) [feature] (done 2026-12-02 15:08) Cost of the most recent turn next to the session average, so expensive turns (a big cache write after a pause) stand out. Needs per-turn usage from the transcript priced per model.

- [x] **Tool Usage Summary widget.** (p3) [feature] (done 2026-12-02 15:08) Counts of tool calls this session from the transcript, e.g. "Edit 12 · Bash 5 · Read 30", with a configurable top-N.

- [x] **Active Subagents widget.** (p3) [feature] (done 2026-12-02 15:08) Number of subagents running right now. First check the transcript records enough (sidechain entries, start/finish) to detect this reliably; drop the item if it doesn't. Upstream issue #299 asks for the same.

- [x] **Context widgets read 0% on a resumed chat.** (p2) [bug] (done 2026-11-27 23:24) Claude Code sends all-zero `context_window` usage until a resumed chat's next API call, and `getContextWindowMetrics` (src/utils/context-window.ts) takes it as real, so the transcript fallback never runs.
  Upstream PR #837 (open 2026-11-27) treats zero readings as unreported. Take it in the next merge, or port it if it stalls.

- [x] **Git widgets read a failed or oversized git status as a clean tree.** (p2) [bug] (done 2026-11-27 23:26) Git Clean Status shows a check and the staged/unstaged/untracked counts show 0 when `git status` fails or times out; output past 1 MiB fails the same way; with Git Cache TTL 0 one failure sticks until HEAD/index change.
  Upstream PR #822 (open). Related: #823 makes the git count widgets count the whole repo when the session sits in a subdirectory, and under `diff.relative = true`.

- [x] **Emoji with a variation selector shift tmux pane borders.** (p2) [bug] (done 2026-11-28 03:35) Cache Timer's default cold glyph `❄️` (U+2744 U+FE0F), and the TUI's `🖥️` label, are narrow characters made emoji by U+FE0F. tmux with `variation-selector-always-wide on` and string-width count them 2 columns, Alacritty 0.18 draws them in 1 (measured 2026-11-28), so every row they appear on draws one column short and the pane border beside it steps left. Use emoji that are wide on their own (e.g. `🧊`), and test that default glyphs carry no U+FE0F on a narrow base.

- [x] **Speed widgets double-count a forked subagent's first response.** (p3) [bug] (done 2026-11-28 06:32) A forked subagent's transcript opens with a copy of the assistant row that spawned it (same `message.id`), and the speed metrics dedupe per file only, so speeds read 2-3x high as a fork starts. Upstream PR #820 (open).

- [x] **Rainbow style shows no backgrounds unless a theme is picked.** (p2) [bug] (done 2026-11-27 23:49) src/utils/widget-styles.ts keeps `settings.powerline.theme`, rainbow defines none, and the renderer only paints backgrounds with a non-custom theme (src/utils/renderer.ts), so with the default undefined theme rainbow renders arrows on no background.
  USAGE.md promises "cycling background colors"; bubble's "colored backgrounds" depends on a theme the same way. Fix: fall back to a default theme (e.g. nord-aurora) when none or `custom` is set, with a renderer test. Confirmed by a sandboxed piped render 2026-11-27.

- [x] **Move fork settings migrations out of upstream's version range.** (p2) [refactor] (done 2026-11-28 00:22) CURRENT_VERSION is 6 in the fork (v4->5 widget styles, v5->6 cache widgets in src/utils/migrations.ts) and 4 upstream. When upstream adds its own v4->5, fork configs at v6 skip it silently and the merge has to renumber by hand.
  Fix: a separate `forkVersion` field (or a disjoint range such as 100+), plus a test that the two numbering schemes never overlap.

- [x] **Bump ink's ws in bun.lock.** (p3) [chore] (done 2026-11-28 07:02) dist/devtools-*.js inlines ws 8.19.0 (via ink 6.2.0), which two published advisories cover (fixed in 8.20.1/8.21.0). It loads only with DEV=true, so the local risk is low. Refresh the lock so it resolves to 8.21.0+ and rebuild, or keep ink's devtools import out of the bundle. Upstream issue #835.

- [x] **Bound the stdin read.** (p3) [bug] (done 2026-11-28 06:32) readStdin (src/ccstatusline.ts) waits for EOF with no timeout, so a host that keeps the pipe open leaves the process running forever. No pile-up here (checked 2026-11-27), so this is defensive. Upstream issue #485, PR #548 (5s timeout, `CCSTATUSLINE_STDIN_TIMEOUT_MS`).

- [x] **Vim keys in the 256-color grid and the Thinking Effort color editor.** (p3) [feature] (done 2026-12-02 15:08) src/tui/components/color-menu/PalettePicker.tsx and src/widgets/shared/effort-colors-editor.tsx handle arrow keys only; wrap them in `withVimArrows` (src/utils/input-guards.ts) with tests, since USAGE says vim keys work everywhere in the TUI.

- [x] **Cache the dotbare lookup.** (p3) [perf] (done 2026-11-28 07:02) src/utils/dotbare.ts calls `execGit` directly, skipping the git caches `runGitArgs` uses, so Git Root Dir spawns up to 3 git processes per render outside a repo under ~. `ls-files -- .` output is also unbounded and fails quietly past the 1 MB buffer. Cache per directory with the git cache TTL and use a bounded query (e.g. `ls-tree --name-only HEAD -- <rel>`).

- [x] **Make `just install-check` catch a stale build.** (p3) [chore] (done 2026-11-28 06:32) It only checks that dist/ccstatusline.js exists and that the link points at it; dist had 2.9.0 baked in while package.json was 2.10.0. Also fail when the version in dist differs from package.json or src/ is newer than dist.

- [x] **Remove dead cache-token helpers in context-window.ts.** (p3) [refactor] (done 2026-11-27 23:24) The `cacheReadTokens`/`cacheCreationTokens` fields and `getContextWindowCacheReadTokens`/`getContextWindowCacheCreationTokens` have no importers, tests included; they are leftovers from the widgets migration v5->6 replaced. Removing them also shrinks the diff against upstream.

- [x] **Fix the Minimal and Pure style descriptions.** (p3) [docs] (done 2026-11-28 07:02) Both set `defaultSeparator: ' '` (src/utils/widget-styles.ts) but say "no separators" there and in USAGE.md. Say "space-separated", or set the separator to `''`.

- [x] **Guard the separator and cap preset lists.** (p3) [test] (done 2026-11-28 07:02) The lists live inside PowerlineSeparatorEditor.tsx, so nothing catches the duplicate caps (ticked fix) coming back. Move them to module constants and test that each mode's hex codes are unique. Names also disagree: E0B8 is "Backward Slant Right" as a separator but "Lower Triangle" as a cap; E0BC is "Forward Slant Right" vs "Diagonal".

- [x] **Stop the sticky-width cache rewriting on every render.** (p2) [bug] (done 2026-12-02 15:57) nextStickyEntry (src/utils/widget-width.ts) returns a new entry whenever the width is unchanged, so every render rewrites the shared ~/.cache/ccstatusline/sticky-widths.json, and two sessions rendering at once can drop each other's update (the held width falls back and the line jumps). Write only when the width grows or the hold expires (refresh `at` at most every holdMs/10), and keep one file per session, pruned by mtime.

- [x] **Per-session turn-cost files, and a cost that never goes back.** (p3) [bug] (done 2026-12-02 15:57) updateTurnCost (src/utils/turn-cost.ts) read-modify-writes the shared turn-costs.json, so a lost update leaves a stale end total and the next turn is overcharged by the difference; a slower, older render can also lower `cost`. Same per-session file fix; never lower `cost` for the same prompt.

- [x] **Last Turn Cost average after a resume.** (p3) [bug] (done 2026-12-02 17:33) The average divides the session total by every prompt in the transcript, but the total restarts on resume (as the code assumes), so 40 earlier prompts make $2 over 2 new turns read "avg $0.05". Count turns from where the total restarted. Check how total_cost_usd behaves on a real resume first.

- [x] **Keep a merged icon's space when its sized target keeps its own.** (p3) [bug] (done 2026-12-02 17:33) applyMergeTargetHiding (src/utils/renderer.ts) blanks a decorative item before the width pass pads its empty target back to its minimum or sticky width, so the icon's columns still vanish and the line shifts. Run the merge hiding after the width pass, or pad the hidden icon too.

- [x] **A width cut on wide characters comes out a column short.** (p3) [bug] (done 2026-12-02 16:59) truncateStyledTextStart('a日本語日本語', 8) gives 7 columns (truncateStyledText does the same at the end), so a maxWidth-only widget still flickers by one column. Pad back to maxWidth in widget-width.ts when a cut happened.

- [x] **Width option tests for Powerline, auto-align, merges and flex.** (p2) [test] (done 2026-12-02 16:50) widget-width.test.ts has one regular-mode end-to-end test. Add: an empty padded widget keeps its Powerline segment and caps, auto-align columns use the padded widths, a no-padding merge chain with minWidth on its head, a flex separator after a sticky widget, excludeFromAutoAlign.

- [x] **Width option loose ends.** (p3) [docs] (done 2026-12-02 16:59) stickyWidthSeconds 0 means "no hold" (the opposite of Git Cache TTL's 0); say so in USAGE and the menu. CLAUDE.md's optional Widget methods list lacks handlesMaxWidth(). maxWidth is still z.number() (fractions, negatives) while minWidth is int().min(0).

- [x] **Parse only the new part of the transcript each render.** (p2) [perf] (done 2026-12-02 17:22) scanTranscript (src/utils/jsonl-metrics.ts) JSON-parses the whole transcript on every render (5.9 MB here), and the turn, tool and growth collectors ride on that. Keep the scan state per (path, inode) with a byte offset and parse only what was appended; reset on shrink or inode change. Measure first: the gain depends on transcript size.

- [x] **Active Subagents: drop the shared subagents directory.** (p3) [bug] (done 2026-12-02 16:59) countActiveSubagents also reads <project>/subagents, which every session of the project would share, so another session's agents could count. No such directory exists here (2026-12-02); look only under the session's own directory, or require the agent id in this transcript.

- [x] **Refresh the README fork section.** (p3) [docs] (done 2026-12-02 17:33) README.md is headed "v2.3.0 - v2.13.0" while the version is 2.18.0, and misses Widget Width, Turns Until Compaction, Test Progress and --test-view, the four 2.17.0 widgets and dotbare Git Root Dir; a blank line is missing before "### v2.2.33".

- [x] **Stop concurrent block-start scans across sessions.** (p2) [perf] (done 2026-12-02 15:57) When the usage data has no session reset time, getCachedBlockMetrics (src/utils/jsonl-cache.ts) falls back to findMostRecentBlockStartTime, which parses every transcript changed in the last 10-48 h, and every open session starts it at once when the cached start is 5 h old (about 960 MB of transcripts here). Take a lock so other sessions reuse the old value, or read only file tails. Upstream issue #839 (open), related #571.

- [x] **Remote connection and SSH widgets.** (p2) [feature] (done 2026-12-02 21:01) Remote Control Status shows the session name
  (`name`, `icon-name`) and can hide while detached; the new SSH Connection widget shows SSH presence,
  reading the tmux session's SSH_CONNECTION inside tmux (src/utils/ssh.ts).

- [x] **Project Version widget.** (p2) [feature] (done 2026-12-02 21:28) Version from manifests (package.json, Cargo.toml,
  pyproject.toml, composer.json, deno.json, VERSION, version.txt) walking up to the repo root, or the
  nearest version tag; +N commits, unreleased mark, source name (src/utils/project-version.ts).

- [x] **Test Progress colors, time, bar and layout options.** (p2) [feature] (done 2026-12-02 22:15) Part colors for ✓, ✗,
  numbers, time and layout (src/widgets/shared/part-colors.ts); time since ago/short/off; bar while
  running or always, width, bar-only, brackets; a layout part replacing the automatic mode text.

- [x] **Project Version: a symlinked cwd skips the walk to the repo root.** (p2) [bug] (done 2026-12-02 22:43) `git rev-parse
  --show-toplevel` gives the real path while the cwd keeps the link, so isWithin fails and
  findManifestVersion (src/utils/project-version.ts) reads only the start directory: cwd link/sub with
  real/package.json shows no version (or the tag). Resolve both with fs.realpathSync before comparing.

- [x] **Project Version: a BOM in a JSON manifest falls through to the parent's version.** (p2) [bug] (done 2026-12-02 22:43)
  JSON.parse throws on a leading U+FEFF and readJsonVersion treats it as no version, so a monorepo
  package saved with a BOM shows the root's version. Strip the BOM before parsing.

- [x] **Project Version: TOML headers with a trailing comment are missed.** (p2) [bug] (done 2026-12-02 22:43) readTomlVersion's
  header regex needs `]$`, so `[package] # main crate` never switches section and the version under it
  is skipped (a workspace member shows the workspace version). Allow `\s*(#.*)?$`; match `[[...]]`
  array headers explicitly too.

- [x] **SSH and layout: one tmux spawn per render each.** (p3) [perf] (done 2026-12-02 22:55) getSshConnection (src/utils/ssh.ts)
  costs about 18 ms a render inside tmux, and Test Progress with its layout shown spawns tmux again
  (resolveTestProgressMode). Memo for a few seconds keyed on TMUX/TMUX_PANE in the cache dir, or read
  both values with one display-message.

- [x] **SSH: an empty SSH_CONNECTION hides SSH_CLIENT.** (p3) [bug] (done 2026-12-02 22:55) `env.SSH_CONNECTION ?? env.SSH_CLIENT`
  in src/utils/ssh.ts: an exported but empty SSH_CONNECTION does not fall through. Use `||`; add a test.

- [x] **Number editor appends to the current value.** (p3) [feature] (done 2026-12-02 23:16) src/widgets/shared/number-editor.tsx
  starts with the value filled in, so typing 5 over 10 gives 105 (clamped to 40). Replace the value on
  the first digit, as a selected field would.

- [x] **Project Version: reuse shared format-options.** (p3) [refactor] (done 2026-12-02 22:43) ProjectVersion.ts cycles its
  format with its own cycleValue; SshStatus and RemoteControlStatus use shared/format-options.

- [x] **Version bump touches four files by hand.** (p2) [chore] (done 2026-12-02 23:16) package.json, plugin.json and
  marketplace.json (twice) are bumped manually; 2.21.0 shipped with the plugin manifests behind. A
  scripts/bump-version.ts (or a Justfile recipe) writing all four, run in the release step.

- [x] **USAGE: Progress Bars still says `p` picks the bar.** (p3) [docs] (done 2026-12-02 23:16) docs/USAGE.md Progress Bars:
  Test Progress sets its bar with b, w and s, and p is its part colors. Name the exception.

- [x] **Agent Name widget.** (p3) [feature] (added 2026-12-02) (done 2026-12-10 19:06) Show the name other sessions use to message this one, useful with peer sessions. Done in 2.33.0: ported from upstream PR #842.

- [x] **Hide Block Reset Timer's transcript estimate.** (p3) [feature] (added 2026-12-02) (done 2026-12-10 19:06) Only matters for API-key sessions: the timer counts down a guessed 5-hour window from transcripts. Upstream issue #836 with PR #843 (open, an `estimated` hide state); take it in the next merge.

- [x] **Run the built dist on Node 20 in CI.** (p3) [test] (added 2026-12-10) (done 2026-12-10 19:06) The build job in .github/workflows/ci.yml only checks that dist/ccstatusline.js exists.
  Nothing there runs the bundle under Node, or at the Node 20 minimum package.json promises. Add a step that pipes scripts/payload.example.json through it with a scratch HOME on Node 20, and one that checks dist/ccstatusline-client is there.

- [x] **Drop the legacy fork version conversion at the next upstream merge.** (p2) [chore] (added 2026-11-28) (done 2026-12-10 19:06) convertLegacyForkVersion (src/utils/fork-migrations.ts) reads a config at version 5 or 6 without forkVersion as the fork's old numbering. Once upstream ships its own version 5, that can't be told apart from an upstream config, so remove the conversion (and its tests) in that merge, after every host has loaded its settings once at 2.12.0 or later.

- [x] **Git CI Status without a pull request.** (p2) [feature] (added 2026-12-10) (done 2026-12-10 19:53) The widget reads only a pull request's checks, so a branch pushed straight to GitHub (every push to this fork's main) shows `-`. Show the pushed commit's jobs then.

- [x] **Toggle the test details pane with a hotkey.** (p2) [feature] (added 2026-12-10) (done 2026-12-10 19:53) Done in 2.34.0: `ccstatusline --test-view toggle`, for a tmux key; the widget always shows.

- [x] **Give the account-email concurrency tests room under load.** (p3) [test] (done 2026-12-02 17:33) src/utils/__tests__/account-email-concurrency.test.ts spawns probe processes against the 5s default timeout and fails 0-3 of 6 under a load average around 30 (2026-11-27), the same before and after the 2.2.34 merge. src/__tests__/ccstatusline-hook-dispatch.test.ts does the same: one test spawns the CLI and took 5.6s at a load average of 47 (2026-11-28), passing alone in 6s total. Give the file a longer limit, as usage-fetch.test.ts has, or make the probes start faster.

- [x] **Merge upstream through 2.2.34.** (p1) [chore] (done 2026-12-05 00:50) 31 upstream commits (2026-11-27). Fork adjustments: Context Bar gains line mode in the fork's mode/label scheme, usage widgets keep their details in upstream's new UsagePercentWidget class, List combines the fast-keypress echo guard with keepHighlightOnItemsChange, Color Menu footer keeps he(x) and now also offers (a)nsi256 at truecolor.

- [x] **Update README and USAGE for 2.3.0-2.8.2.** (p2) [docs] (done 2026-11-04 01:51) README has a section on the fork in Recent Updates, and USAGE covers separator presets, tri-state overrides, widget style order, Context Bar labels, vim keys, q, the local install option and Remote Control Status.

- [x] **Merge upstream main.** (p1) [chore] (done 2026-11-04 01:51) The fork is 66 commits behind upstream/main (merge base at 2.2.32), 38 of them fixes that affect the numbers it shows.
  By commit title: API responses counted twice in speed and token metrics (#622, #725, #735), output tokens counted in context % (#730), stale usage windows (#736), an outdated service status shown as current (#772). Includes the v2.2.33 tag. Expect conflicts around the fork's widget styles and cache widget migrations; re-run the lint and tests afterwards.

- [x] **Fix git-hardening test failing on every local run.** (p1) [test] (done 2026-11-04 01:51) "keeps Git LFS installed into the repository config" fails in src/utils/__tests__/git-hardening-exec.test.ts, so `bun test` is red locally (3251 pass, 1 fail).
  Under the local Bun 1.3.11, execFileSync without `env` ignores changes to process.env, so the fake git-lfs on PATH and GIT_CONFIG_GLOBAL never reach the child. That also means "keeps running filter drivers from the user's own config" passes without testing anything, and the suite runs against the real ~/.gitconfig. Passing `env: process.env` in both the execGit and plainGit helpers gives 6 of 6 (tried on a scratch copy).

- [x] **Find why loadClaudeSettingsSync fails intermittently in CI.** (p2) [test] (done 2026-11-04 01:51) At 2.6.0 ThinkingEffort.test.ts stubbed claude-settings with a factory vi.mock, which Bun doesn't limit to one file, and CI's file order varies between runs, so claude-settings.test.ts sometimes ran after it and got the stub. Running the pair on bf0c1c1 fails the same 3 tests every time on Bun 1.3.11 and 1.4.3, and passes on current main. Upstream's 14367e0 fixed it and arrived with the 2026-11-03 merge; no project module has a factory mock now.

- [x] **Pin the Bun version.** (p3) [chore] (done 2026-11-04 01:51) package.json has `packageManager: bun@1.3.11`, the version on this machine, and CI and publish read it through `bun-version-file`. Upgrading Bun now means changing that one line.

- [x] **Stop loading ink when rendering the status line.** (p2) [perf] (done 2026-11-04 01:51) Widgets import Box, Text and useInput from src/widgets/shared/ink.ts, which the TUI entry fills in, and a test checks piped mode can't reach ink through static imports. Over 40 alternating renders, median wall time went from 445ms to 342ms and CPU from 502ms to 388ms (bare node 48ms). React stays, since it is cheap to load.

- [x] **Stop the update checker offering upstream.** (p3) [bug] (done 2026-11-04 01:51) Check for Updates is hidden for self-managed installs, which covers a local build, and the plugin wizard uses the bare `ccstatusline` and stops if it isn't on PATH. The install menu's npm options still install upstream's package, but only appear when ccstatusline isn't installed.

- [x] **Write Claude settings atomically.** (p3) [bug] (done 2026-11-04 01:51) saveClaudeSettings now uses config.ts's temp file plus rename, which keeps symlinks and file mode.

- [x] **Correct the Node 14 claim.** (p3) [docs] (done 2026-11-04 01:51) engines and the docs now say Node 20+, ink's declared minimum. Node 14 fails with a SyntaxError on `??=`; 16.20 and 18.20 happen to start, piped and TUI, but are unsupported. --target-version isn't a bun build flag and changed nothing, so it's gone.

- [x] **Refresh AGENTS.md.** (p3) [docs] (done 2026-11-04 01:51) Model context, the Widget interface, widget names, bundling and how tests run now match the code.

- [x] **Add direct tests for untested widgets and TUI components.** (p3) [test] (done 2026-11-04 01:51) 81 new tests for ClaudeSessionId, CustomSymbol, CustomText, GitWorktreeBranch, GitWorktreeName, GitWorktreeOriginalBranch, TerminalWidth, Version, ConfirmDialog, ExportConfigDialog, ImportConfigDialog, LabelEditor, WidgetStyleSelector, guid, jsonl-metadata and move-item; List got its tests in 2.7.1. 18 deliberate breaks in that code were all caught. jsonl-cache, fuzzy, proxy-agent and jsonl-session already have tests that reach them.

- [x] **Keep the version sites in sync.** (p3) [chore] (done 2026-11-04 01:51) src/__tests__/version-sites.test.ts fails if the four places disagree.

- [x] **Add the missing v2.4.0 and v2.5.0 tags.** (p3) [chore] (done 2026-11-04 01:51) Annotated tags on 186e38e and e803cb0, dated as those commits.

- [x] **Track TODO.md and CHANGELOG.md, ignore local Claude settings.** (p3) [chore] (done 2026-11-04 01:51) Both are tracked, and .claude/settings.local.json is ignored.

- [x] **allow context window widget to show more compact percentage/size labels or none at all (raw)** (done 2026-11-04 01:51)

- [x] **background color is showing black when it should be transparent** (done 2026-11-04 01:51)

- [x] **Decide override 'none' semantics.** (done 2026-11-04 01:51) GlobalOverridesMenu cycles disabled -> none -> colors, but the renderer treats 'none' as no override, so it renders the same as disabled. ColorMenu.tsx:382 counts 'none' as an active override, so the UI and output disagree. Either give 'none' meaning in the renderer (e.g. force no color) or drop the extra state.

- [x] **Remove duplicate cap presets.** (done 2026-11-04 01:51) Duplicate E0BA/E0BE and E0B8/E0BC entries made Flame/Waveform caps unreachable when cycling.

- [x] **Restore passing lint and tests after 78c41dd.** (done 2026-11-04 01:51)

- [x] **Bump to 2.4.0 and push.** (done 2026-11-04 01:51)

- [x] **Test Progress: new layout names, shown sooner.** (p2) [feature] (added 2026-12-11) (done 2026-12-11 09:58) test-progress 1.23.0 names its layouts right, left, top, bottom, compact-bottom and compact-top; a changed layout waits up to 15 s for tmux's cached answer and 5 s for the next draw.

- [x] **--help in help-format v1, with completion and manpage commands.** (p2) [feature] (added 2026-12-12) (done 2026-12-12 00:28) Done in 2.37.0: `--help` in the layout fzf-tab's previews read, `ccstatusline completion zsh|bash` and `ccstatusline manpage`, all from one spec in the code, with a test that fails when the committed man page, completions or README usage drift from it.

## 8. Completion data

- [x] **Completion data, the help-format v1 addendum.** (p2) [feature] (added 2026-12-12) (done 2026-12-12 05:57) The
  "Completion data" rule now in `~/.claude/CLAUDE.md`'s --help format (settled with the fzf-tab
  session on 2026-12-12; fzf-tab's list and preview show it):
  - Every item `ccstatusline`'s zsh completion offers has a description and something to preview:
    subcommands their line-1 summary and their help, switches their Switches entry, and literal
    values (fields, tags, modes, names from the tool's data) a one-line summary in the list and a
    page of their own, `ccstatusline help TOPIC`: help-format v1 (line 1 `ccstatusline TOPIC - summary`, Usage,
    Description, Examples), fast and side-effect free, an unknown topic exits non-zero.
  - The data lives in the same spec as the help, man page and completions; a test fails when an
    item lacks its summary or its page.
  - Subcommands and switches in separate completion groups (zsh tags), never one mixed group.
  - Where `ccstatusline` has fields: the forms exact and the same everywhere, `FIELD:VALUE` filters
    (`~FIELD:VALUE` excludes), `FIELD=VALUE`, `FIELD=+VALUE` and `FIELD=-VALUE` assign.
  - Every Examples entry a whole command starting with `ccstatusline`, copyable as typed (quoted values
    quoted), its explanation line under it at indent 6: fzf-tab's examples group (shell 0.232.0)
    offers them as completions filtered by the words typed, the explanation as the description.

## 7. Status line CPU, round two

- [x] **The render client costs as much as the server.** (p2) [perf] (added 2026-12-11) (done 2026-12-11 02:03) About 11 ms of CPU a draw: `src/ccstatusline-client` runs sh, readlink, cat, env and socat, 12 forks in all. A small compiled client, or a script with fewer forks, would take most of that away.

- [x] **Long transcripts slow every draw.** (p2) [perf] (added 2026-12-11) (done 2026-12-11 02:03) 20 ms of server CPU with a 43 MB transcript, 6-9 ms with small ones. The server reads and deserializes the saved scan each draw (src/utils/transcript-scan-cache.ts); it could keep it in memory.
  Done differently: that state is small, and finishing a scan changes it, so it is still read each draw. The cost was subagent transcripts parsed again every draw (now kept while they hold still) and 1 MiB reads and buffers (now sized to the need).

- [x] **The server rebuilds unchanged state each draw.** (p3) [perf] (added 2026-12-11) (done 2026-12-11 05:40) Replacing the environment, parsing the request and validating settings are about 18% of its CPU. Skip what is the same as last time (`replaceEnvironment`, `loadSettings`).
  Done: a request is parsed once, and only the environment variables that differ are written (about 2.2 ms to 0.4 ms a draw). Settings are still validated each draw: keeping them saved only 0.13 ms.

## 6. Status line CPU

- [x] **Git runs about 4 times a second with six sessions open.** (p1) [perf] (added 2026-12-11) (done 2026-12-11 00:34) Measured 247 calls in 60 s: seven commands per repository, repeated whenever the 5 s cache expires.
  `gitCacheTtlSeconds` equals Claude Code's refreshInterval, so about every second draw misses. Commands that read only refs (src/utils/git.ts `runCachedGit`) could stay cached until the refs change.
  `rev-parse --show-toplevel` also runs twice: src/utils/project-version.ts passes it as an argument list, so its cache key differs from the widgets'.

- [x] **Test Progress rereads the whole event log each draw.** (p1) [perf] (added 2026-12-11) (done 2026-12-11 00:34) About 10 ms of a draw; `readLatestTestRun` (src/utils/test-progress.ts) reads and splits up to 1.2 MB even for a finished run. Keep the summary while the file's identity, size and mtime hold.

- [x] **tmux queries rerun every 5 s.** (p2) [perf] (added 2026-12-11) (done 2026-12-11 00:34) About 80 cache writes a minute, one per tmux call: `TMUX_CACHE_TTL_MS` (src/utils/tmux-cache.ts) has the same 5 s expiry problem as git.

- [x] **The benchmark misses the live server's load.** (p3) [perf] (added 2026-12-11) (done 2026-12-11 00:34) `bun run bench` reports 0.0 ms client CPU (GNU time counts in 10 ms steps), one session and no git or tmux call counts (scripts/bench.ts).

## 5. Render server and refresh follow-ups (2026-12-04)

- [x] **Client deadline for a busy server.** (p1) [bug] (done 2026-12-04 03:02) The server draws one request at a time, so one session's slow draw (a custom command near its timeout, a usage request on a slow network) held every other session's status line for up to 20s. The client now waits `CCSTATUSLINE_CLIENT_TIMEOUT` seconds (default 2), then draws on its own; it starts a server only when nothing listens, and the server skips draws whose client gave up.

- [x] **Refresh Interval menu saves both files at once.** (p2) [bug] (done 2026-12-04 03:02) It wrote Claude Code's refreshInterval at once but ccstatusline's refreshSeconds only on save, so quitting without saving left them disagreeing.

- [x] **Refresh slow widgets on activity.** (p2) [feature] (done 2026-12-04 03:51) Claude Code also draws after events (a tool finishing), and a widget on a long interval ignores those: a 60s git widget keeps the old branch for up to a minute after a checkout. Render a widget again when the transcript's size or mtime changed since its last render, per widget or globally; the transcript scan cache already tracks both.

- [x] **Raise the TUI tests' timeouts under load.** (p2) [test] (done 2026-12-04 03:51) At load 35-55 about 50 tests time out at bun's 5s default (App, App-dev-reload, App-quit, ItemsEditor, custom-command-process, account-email-concurrency, usage-fetch); each passes alone. Give those files a longer limit, or mark them slow, so a full run passes on a busy machine.

- [x] **Preview widgets on their own intervals.** (p3) [feature] (done 2026-12-04 03:51) The TUI preview simulates refreshes at Claude Code's interval; a widget on a longer one should hold its output there too, or the preview looks livelier than the status line.

- [x] **Two servers starting at once.** (p3) [bug] (done 2026-12-04 03:51) If two first draws start servers together, the later one can remove the earlier one's socket file and bind its own, leaving the first listening on an unlinked path until its 10-minute idle exit. Harmless; bind to a temporary path and rename it into place to close the window.

- [x] **Don't chmod a custom socket's directory.** (p3) [bug] (added 2026-12-10) (done 2026-12-10 19:06) `serve()` (src/utils/render-server.ts) sets the socket's parent directory to 0700, whatever it is.
  With `CCSTATUSLINE_SOCKET=~/x.sock` that changes the home directory's mode, and with one under /tmp the chmod fails, so the server never starts. Chmod only the default directory or one it just created; refuse an existing one that other users can enter.

- [x] **Install with the client by default.** (p3) [feature] (added 2026-12-04) (done 2026-12-10 19:06) Once the render server has run for a while without trouble, have the TUI install `ccstatusline-client` as the status line command when socat is installed.

## 4. Refresh cost (2026-12-04)

- [x] **Render server.** (p1) [perf] (done 2026-12-04 00:45) A long-running ccstatusline renders each draw for a socat client, opt-in, falling back to a normal run; per-request environment and directory, module state reset or listed.

- [x] **Per-widget refresh intervals.** (p2) [feature] (done 2026-12-04 02:10) A widget may refresh more often than the rest: Claude Code's interval becomes the shortest, and the other widgets reuse their last output until their own interval passes. Saves at most the widgets' ~30 ms of a ~165 ms draw (docs/BENCHMARKS.md).

## 3. Bar animation timing (2026-12-03)

- [x] **Bars move one step per status line draw.** (p1) [bug] (done 2026-12-03 05:16) The step came from the clock in half seconds, so at a multi-second refresh interval bars jumped by varying steps and `edge` could never flash.

- [x] **Bar animation speed.** (p2) [feature] (done 2026-12-03 05:16) slow, normal or fast steps per draw, per widget and global.

- [x] **Previews move at the refresh interval and speed.** (p2) [feature] (done 2026-12-03 05:16) The line editor's preview and the bar style editor's sample step once per Claude Code refresh interval.

- [x] **Bar style sample at the widget's own width.** (p2) [feature] (done 2026-12-03 05:16) The sample renders the widget itself; a sample width row tries others without saving.

- [x] **Faster startup for piped renders.** (p2) [perf] (done 2026-12-04 00:04) Reaching main went from 185 to 98 ms and a draw from 260 to 164 ms: network code loads only for a request, the build is minified without zod's locales, and Node's compile cache is on. Loading only the configured widgets measured 5 ms and was dropped (docs/BENCHMARKS.md).

## 2. Widget and editor batch (2026-12-03)

- [x] **Dotbare in Git Branch and Git Ahead/Behind.** (p2) [feature] (done 2026-12-03 03:30) In a directory dotbare tracks (no git repo of its own), read the dotbare repository, with its own color (brightYellow by default).

- [x] **Git Root Dir: subfolder formats and part colors.** (p2) [feature] (done 2026-12-03 03:30) `s` cycles `root (sub)`, `sub` alone and off; the root, dotbare and subfolder names each take a color in a `p` editor (root: widget color, dotbare: brightYellow, subfolder: brightCyan).

- [x] **Custom hex bar gradients and highlight color.** (p2) [feature] (done 2026-12-03 03:30) The bar style editor takes typed gradient stops and a hex color for the animation highlight, where today a custom gradient goes only in the JSON.

- [x] **More bar animations.** (p2) [feature] (done 2026-12-03 03:30) pulse, flow, bounce and edge beside shimmer; an animate value of `true` stays shimmer.

- [x] **More gradient presets and reversed gradients.** (p2) [feature] (done 2026-12-03 03:30) Bar-friendly presets, and a reverse row in the bar style editor, per widget and global.

- [x] **Animate bars in the preview.** (p2) [feature] (done 2026-12-03 03:30) The TUI preview and the bar style editor's sample redraw on a timer while a bar animates.

- [x] **Test Progress: field lists for idle and running.** (p2) [feature] (done 2026-12-03 03:30) Each state an ordered field list with its own separator, e.g. `layout · result · age` idle and `bar progress failed` running; fields with nothing to show drop out; per-field formats and colors.

- [x] **Tab switches between Configure Line and Configure Colors.** (p2) [feature] (done 2026-12-03 03:30) Same line, same selected widget.

- [x] **Project Version: colors for the tag distance and unreleased mark.** (p2) [feature] (done 2026-12-03 03:30) A `p` editor; `+N` yellow and `*` brightRed by default.
