# Changelog

All notable changes to this fork of [ccstatusline](https://github.com/sirmalloc/ccstatusline) are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Versions up to 2.2.32 are upstream releases: see the "Recent Updates" section of the README.

## [Unreleased]

## [2.47.2] - 2026-12-31

### Fixed

- The plugin's README no longer lists the `notify` test view, removed in 2.46.0, and names `header`, `footer`, `off`, `default`, `toggle` and `--global`.

## [2.47.1] - 2026-12-31

### Changed

- AGENTS.md (CLAUDE.md links to it) covers adding a widget, `just install` and `just bump`, the plugin directory and threshold presets, and says how git is really run.

## [2.47.0] - 2026-12-31

### Added

- Test Notify, a widget of its own for the notification status that was Test Progress's `notify` field: as an icon and a word, either one (`f`), the word with or without parentheses (`s`), an icon (`g`) and a color (`p`) for each status, and a hide state for each (`h`).
- `ccstatusline --test-view` takes `header` and `footer` for `compact-top` and `compact-bottom`.

### Changed

- Test Progress names the layout `right`, `left`, `top`, `bottom`, `header` or `footer`, without `pane`. `l` turns it on or off, as it has one form now.
- Model's context suffix is on `s`, Last Turn Cost's average on `v` and Cache Misses' format on `f`.

### Removed

- Test Progress's `notify` field and its `i` key. A field list that still names it shows the other fields; add Test Notify beside it instead.

### Fixed

- Keys of four widgets that the line editor took for itself: Test Progress's `i` inserted a widget, Model's `c` cleared the line, Last Turn Cost's `a` added a widget and Cache Misses' `d` deleted it.

## [2.46.0] - 2026-12-30

### Added

- Test Progress has two more fields for its lists (`F`), from claude-tasks (`~/.shell`): `notify`, the session's notification status as a bell and a word (`(off)`, `(tests)`, `(all)`; `i` cycles both, icon, word), and `tasks`, how many background tasks run, else how many have ended. The bell has a color for each status, and its word and both counts one each, in the part colors.

### Removed

- The `notify` test view: test-progress 1.34.0 has no such layout. It is read as `off`; `claude-tasks notify` sets what shows in the notification.

## [2.45.2] - 2026-12-30

### Changed

- The Test Progress widget names the `notify` layout `notifyd`, not `pane notify`: that layout has no pane.

## [2.45.1] - 2026-12-30

### Changed

- Bars are full, and percentages read 100%, only at 100%: a 10-cell bar at 95% leaves its last cell empty (smooth bars show seven eighths), and 99.97% reads 99.9% rather than 100%. Likewise a percentage above zero never reads 0. A finished test run with failures draws its bar short of full.
- The unsaved changes list and the Ctrl+S summary report lines that swapped places as moved, not as one removed and one added.

### Fixed

- A served draw that showed slow widgets' last output still waited for their refresh (and the daily cache prune) before the client got its end, and a client that timed out threw a good answer away. The server now sends the answer whole first.
- A render server whose idle time ran out during a draw closed its socket under the draws after it; and two servers starting beside a stale start lock could both take it over.
- The sh client with an unreadable `CCSTATUSLINE_CLIENT_TIMEOUT` (or 0) never reached the server and started one on every draw.
- A `rate_limits` reset time past what a date can hold (sent in microseconds) replaced the whole status line with an error; the field is now dropped.
- Custom Text and Custom Command output that turned on bold or underline left it on for the separators and widgets after it.
- A custom command timeout of 0 or less set by hand left the command without a deadline; it now gets the default 1000 ms.
- `--help` and the other commands wrote Node's compile cache under `~/.cache` (help-format v1: help writes nothing). Draws still use it.
- zsh completion offered nothing after `--test-view=VIEW` (the `=` form).

## [2.45.0] - 2026-12-30

### Added

- `ccstatusline --serve-status [--json]` prints the render server's statistics: renders, mean and p95 render time, abandoned draws, client timeouts, queue depth and the slowest widgets.
- When a served draw is short of time, custom command and git widgets show their last output and refresh right after the answer, so one slow widget no longer pushes every session into drawing on its own.
- `ccstatusline doctor` checks the install links and build, the render-server client, socat and socket, Claude Code's statusLine and refreshInterval, and settings.json (every invalid value with its path), lists the cache folders with their sizes, and `--prune` clears stale cache files; it exits 1 when a check fails.
- `ccstatusline help widgets` lists every widget type by category, and `ccstatusline help widget TYPE` describes one (category, hide states, metadata keys); the shells complete widget types after `help widget`.
- The TUI shows your unsaved changes: the quit prompt lists them, Ctrl+S says what it saved (e.g. "Saved: 2 widgets changed on line 1, 1 line added"), and Ctrl+Z in the line editor undoes the last change.

### Changed

- ccstatusline-client tells the render server when it stops waiting, and the server skips a draw whose client has already given up instead of rendering it for nobody.
- The compiled ccstatusline-client no longer needs socat: the TUI offers it and the bench measures it without socat, and with no server running it has one started.

### Fixed

- The PR and CI widgets' background refresh asks git for origin and the branch once instead of up to three times each, and asks neither gh nor glab when origin is a path on this machine: about 40% fewer git processes with several sessions open.
- `ccstatusline --help | head -1` and other CLI output piped into a reader that closes early stop quietly instead of crashing with EPIPE.
- An idle render server could take the request timeout to exit after a client gave up or another server checked whether it was answering (seen under Bun 1.4).

## [2.44.0] - 2026-12-30

### Added

- `ccstatusline help environment`: the environment variables and files ccstatusline reads, also the man page's ENVIRONMENT and FILES sections.

### Changed

- A slow usage API no longer holds up the status line: a due usage cache is shown at once while a background process refreshes it. The first fetch for a login still waits.
- ccstatusline prunes its cache once a day, after drawing: files of the account-email, skills, PR/MR and git caches unused for 14 days, temporary files left over for a day, and the old `usage.json`.
- Git Is Fork shows nothing outside a fork by default; with the not-fork state shown it reads `(no fork)` instead of `isFork: false`. A v3 config that turned "hide when not a fork" off keeps it shown.
- Project Version shows `(no version)`, like the other placeholders.
- `ccstatusline --help` keeps to the sections help-format v1 allows at the top level; `--test-view[=VIEW]` is spelled the same everywhere, and its values are listed on the switch.

### Fixed

- Spend Limit Usage and Spend Limit Amount read 0 once the spend limit has reset, as the session and weekly usage do.
- The render server keeps each session's home folder for the Claude status, terminal width, daily spend and usage caches; it used the folder it was started with.

### Removed

- The remotion video tooling, react-dom, and the unused configTemplates/ and vitest.config.ts.

## [2.43.0] - 2026-12-30

### Added

- Spend Limit Reset Timer: the time until the spend limit resets, with the options of Weekly Reset Timer (compact, hours only, date, bars).
- Spend Limit Amount can show the limit's period (`$500.00/mo`), off by default (`p` in the editor).
- Cache Misses can count only the unexpected misses (less the rebuilds Claude Code expected) or list them by cause (`ttl 3 · tools 1`); `d` in the editor cycles the view, and the total stays the default.
- Model can show the context suffix short (`Opus 4.6 1M`) or in full (`c` in the editor); it is still left out by default.
- Threshold presets for the Block, Weekly and Weekly Fable Limit Timers (minutes left), Cache Timer (seconds left), Test Progress (failed tests) and Cache Misses: `T` in the editor fills them in.
- Every widget has detail text in the items editor.

### Changed

- Cache Hit Rate's session scope uses the hit ratio Claude Code reports, which is right on resumed sessions too; `s` in the editor goes back to the transcript.
- JJ placeholders use parentheses, like the git ones: `(no jj)`.

### Removed

- Git Staged, Unstaged and Untracked no longer report a numeric value; nothing used it.

## [2.42.0] - 2026-12-29

### Changed

- Git Conflicts hides `⚠0` by default, as Git Ahead/Behind hides `↑0↓0`; a widget set to the clean display still shows its ✓, and the hide list can bring zero back.
- An unknown switch is an error: `ccstatusline` prints `unknown switch` with a pointer to `--help` and exits 2, piped or on a terminal, instead of drawing the status line or opening the editor.
- Custom commands get `terminal_width` as the width the status line itself uses: the terminal width less its 5 reserved columns, capped by the maximum line width.
- Git placeholders all use parentheses: `(no git)`, `(no remote)`, `(no upstream)`.
- Extra Usage Daily Budget shows a steady allowance for the day, `(limit - used + spent today) / days left`, instead of shrinking with each dollar spent today.

### Fixed

- The render server draws at the width of the terminal of the session it draws for; it used to find no terminal of its own.
- `CCSTATUSLINE_MAX_WIDTH=0` lifts a maximum line width set in the settings, as documented.
- Git Origin, Git Upstream and Git Is Fork widgets show `(no git)` outside a repository and can be hidden there, like the other git widgets.
- Block Timer shows `[Loading]` or the usage error when it has no data, instead of `0hr 0m`, and no longer reads as fully used to a threshold.
- Cache Timer shows HOT while a turn is running and keeps its 5 s safety margin when Claude Code reports the cache expiry.
- Ctrl+C in the editor asks before dropping unsaved changes; a second Ctrl+C quits without saving.
- Export Config asks before overwriting an existing file, and its path field has cursor movement.
- The PR/MR widgets back off failed refreshes, from 30 s up to 10 min, instead of starting a refresher every 30 s.
- The usage widgets keep showing the last usage through a token refresh while the usage API fails.
- A stale cache lock taken over by two sessions at once is held by only one, and a session never removes another's lock.
- Shared cache files are replaced whole, so another session never reads one half written.

## [2.41.4] - 2026-12-29

### Changed

- The saved transcript scan is stored in columns instead of one object per API call, so a long session's status line reads it in about a millisecond instead of tens of milliseconds, from a file half the size. Each session rescans its transcript once after the upgrade.

## [2.41.3] - 2026-12-29

### Fixed

- Settings this version doesn't know (from a newer release, or a setting an upstream merge dropped) survive a save from the TUI instead of being deleted, in `settings.json` and in each widget. A file written by a newer ccstatusline is backed up beside it (`settings.json.v<version>.bak`) before the first save over it, and the TUI says so. Importing a config still takes only the settings this version knows.
- One invalid value in `settings.json` no longer replaces your whole configuration with the defaults: that value is left out (its default applies), a widget too broken to keep shows as `⚠ <type>`, and the rest of your settings render. The badge names the first bad value, such as `⚠ config: lines[0][1].metadata.refreshSeconds`, and the file is left as it is for you to fix. A bad `version` still falls back to the defaults.
- The TUI's **Install to Claude Code** offers only the local install (the `ccstatusline` that `just install` links): its Pinned and Auto-update choices installed upstream's npm package, which lacks this fork's widgets and would have replaced the local build.
- Usage widgets no longer show a 5-hour or weekly window after its reset time: its usage reads 0% until new numbers arrive, and Block Timer, Block Reset Timer and Weekly Reset Timer say "reset" instead of `0m` or `5hr`.

## [2.41.2] - 2026-12-29

### Fixed

- A `null` in any status JSON field Claude Code sends (a cost, the model name, a rate-limit window) no longer blanks the whole status line: the field is read as absent and the rest renders.
- A line cut to the terminal width now ends with a color reset, so its last colors no longer run on into whatever the terminal draws next.
- Auto-align in the bubble and rainbow styles lines columns up again: widths were measured with the padding in settings.json instead of the style's own.
- The render server no longer draws for a client that stopped waiting behind a slow draw. Under Node, which the built status line runs on, it drew every such request anyway, so one slow widget doubled the server's work.

## [2.41.1] - 2026-12-29

### Changed

- `npm run lint` runs `lint:types` (tsc) and `lint:eslint` as two scripts, so npm prints each tool as it
  starts and test-progress reports them as separate steps.

## [2.41.0] - 2026-12-12

### Added

- Widget width padding can be centered: with a minimum or sticky width, "Padding goes" in the (W)idth editor now cycles left, center and right, and center splits the blanks between both sides (`widthAlign: "center"`).

## [2.40.0] - 2026-12-12

### Added

- A maximum line width, so flex separators on a wide terminal leave no wider gap than you want: **Max Line Width** under **Configure Status Line** (`maxLineWidth` in `settings.json`, or `CCSTATUSLINE_MAX_WIDTH`), in columns. Lines are laid out and truncated within it; a narrower terminal still wins, and `0`, the default, is no limit.

## [2.39.1] - 2026-12-12

### Fixed

- Threshold colors set to blend no longer turn gray between stops of far-apart hues. A context bar going from blue to yellow drew an olive gray halfway there that looked like neither; it now passes through cyan and green at full strength. Blends between nearby hues, such as green to yellow or yellow to red, look much as before.

## [2.39.0] - 2026-12-12

### Changed

- Git CI Status draws each state in its own color: failing `✗` red, pending `●` yellow and passing `✓` green, with the count or job name after each mark. `p` in the widget's editor picks other colors or turns them off, which brings back the single widget color.

## [2.38.0] - 2026-12-12

### Added

- `ccstatusline help TOPIC` prints a page of its own for each value the completions offer: every `--test-view` view (`off`, `right`, ..., `next`, `toggle`) and both shells of `completion` (`zsh`, `bash`), with its usage, what it does and examples. fzf-tab's previews show it for a highlighted value; the man page has them under TOPICS. An unknown topic exits 1.
- The zsh completion of `ccstatusline help` offers the topics as well as the commands, each in a group of its own; shells and views come in groups of their own too.

### Changed

- Every example in the help starts with `ccstatusline` and can be pasted as it is: the bash completion example is now `ccstatusline completion bash > ~/.local/share/bash-completion/completions/ccstatusline`.

## [2.37.0] - 2026-12-12

### Added

- `ccstatusline completion zsh|bash` prints the completion scripts, `ccstatusline manpage` the man page, and `ccstatusline help [COMMAND]` the help; `COMMAND --help` and `COMMAND -h` print the same. `just install` now installs the man page and completions from the build.
- `--config=FILE` and `--test-view=VIEW` work as well as `--config FILE` and `--test-view VIEW`.
- The zsh completion completes `-t` with the tmux panes, and offers `--global` and `-t` after `--test-view`.

### Changed

- `--help` is in the layout fzf-tab's previews read: a summary line, then Usage, Description, Commands, Arguments, Switches, Environment, Files and Examples, wrapped to `FZF_PREVIEW_COLUMNS`, `COLUMNS` or the terminal (at most 100 columns), in color on a terminal or with `CLICOLOR_FORCE`, never with `NO_COLOR`. It answers in about 70 ms, without loading the status line.
- The help, the man page, both completions and the README's usage block come from one spec, `src/cli/spec.ts`; a test fails when a committed copy differs (`just cli-docs` writes them).
- A word that is not a command, such as `ccstatusline foo`, is refused with an error instead of being ignored.

## [2.36.0] - 2026-12-11

### Added

- Test Progress and `--test-view` know test-progress 1.23.0's layouts: `right`, `left`, `top`, `bottom`, `compact-bottom` and `compact-top`. `side` and `compact`, their old names, still work.

### Changed

- Test Progress names the layout `right` or `pane right` instead of `side` or `pane side`, and `compact bottom` instead of `compact`.
- A test pane layout set through test-progress shows on the next draw, instead of up to 15 seconds later.

## [2.35.1] - 2026-12-11

### Changed

- The render server spends about 2 ms less CPU on each draw: it parses a request once, and changes only the environment variables that differ from the last draw's.

## [2.35.0] - 2026-12-11

### Changed

- A draw through the render server costs about a third of the CPU it did, the client included. On Linux with a C compiler, the build compiles `ccstatusline-client`, which takes under 1 ms instead of 14; the shell script stays beside it as `ccstatusline-client.sh`. Finished subagents' transcripts are no longer read again on every draw, and less of the session's own is.

## [2.34.1] - 2026-12-11

### Changed

- The status line starts far fewer processes: with six sessions open, git runs about 0.4 times a second instead of 4, and the CPU use of the render server and what it runs falls from 3.8% to 1.5% of a core (`ccstatusline-client` adds about 1.3% to both). The repository root, branch, ahead/behind counts and version tags are read again when a commit, push, fetch, tag or switch changes them, and at least once a minute, instead of every Git Cache TTL.
- Under the render server, Test Progress reads a run's events again only when they change.
- tmux is asked at most every 15 seconds instead of 5, so a changed test pane layout or an SSH attach can take that long to show.
- `bun run bench` also measures several sessions sharing a render server, with the git and tmux calls they make (`--sessions`, `--seconds`), and times a draw's CPU finer than 10 ms.

## [2.34.0] - 2026-12-10

### Added

- Git CI Status shows the jobs of the branch's newest pushed commit when it has no open pull request, so pushes straight to a branch show their CI.
- Git CI Status can list the jobs by name (`n` in the editor): `✗Build ●Test ✓Lint`.
- `ccstatusline --test-view toggle` closes the test-progress pane or opens it again, for a tmux key; `-t PANE` names the pane. The Test Progress widget keeps showing the run.

### Changed

- Git CI Status no longer shows a merged or closed pull request's checks when the pushed commit has its own.

## [2.33.0] - 2026-12-10

### Added

- Agent Name widget: the name other Claude Code sessions use to message this one.
- Block Reset Timer has an `estimated` hide state: it hides a reset time guessed from transcripts, as an API-key session gets, and keeps reported ones.

### Changed

- The TUI's "Use existing local install" sets up `ccstatusline-client`, which draws through the render server, when it is on PATH beside `ccstatusline` and `socat` is installed.
- Remote Control Status reads the most recently updated session file, so one left by a crashed session no longer decides.

### Fixed

- A custom `CCSTATUSLINE_SOCKET` no longer changes the mode of the directory it is in. The render server turns down an existing directory that other users can enter; `ccstatusline --serve` says so.
- The TUI treats a status line that runs `ccstatusline-client` as a self-managed install.

### Removed

- Settings files and exports from this fork before 2.12.0 that were never loaded since (version 5 or 6 without `forkVersion`) are no longer renumbered. Such an export no longer imports.

## [2.32.2] - 2026-12-04

### Fixed

- CI passes on pushed version tags: the render server parity test expected the branch `main`, but a tag checkout has a detached HEAD, which the git-branch widget draws as the short commit.

## [2.32.1] - 2026-12-04

### Changed

- The line editor notes a widget's own refresh settings, as `(refresh: 60s, activity)`, and the Shift+R editor says when "also on activity" can't change anything (no interval of the widget's own or a global one).
- `--help` and the man page list `CCSTATUSLINE_CLIENT_TIMEOUT`.
- `bun run bench` also times draws where every widget reuses its output; docs/BENCHMARKS.md has a 2.32.0 run.

## [2.32.0] - 2026-12-04

### Added

- A widget on a refresh interval can also render again on activity (`a` in the Shift+R editor): as soon as the session's transcript has grown, so a slow git widget shows a checkout at the next draw.

### Changed

- The preview moves an animated bar only on the draws its widget renders on, and ticks at the shortest refresh interval set, as the status line does.

### Fixed

- Two render servers starting together beside a stale socket no longer leave one listening where no client reaches it: a start lock lets one at a time check and bind.
- Tests that drive the TUI or start processes have a 30s limit instead of bun's 5s, so a full run passes on a busy machine.

## [2.31.1] - 2026-12-04

### Fixed

- `ccstatusline-client` no longer waits on a render server busy with another session's slow draw: after `CCSTATUSLINE_CLIENT_TIMEOUT` seconds (2 by default) it draws on its own, and it no longer starts a second server when the first is only busy. The server skips draws whose client has stopped waiting.
- The Refresh Interval in Configure Status Line saves ccstatusline's interval at once, as it already did Claude Code's, so quitting without saving no longer leaves the two out of step.
- The Refresh Interval row no longer shows the new interval after Claude Code's settings.json could not be written (since 2.31.0); nothing changes unless that write succeeds.

## [2.31.0] - 2026-12-04

### Added

- Refresh intervals per widget: `R` in the line editor sets how often a widget renders, and the Refresh Interval in Configure Status Line becomes the interval the other widgets follow. Claude Code draws as often as the shortest asks; a widget whose interval hasn't passed shows its last output. See Refresh Intervals in docs/USAGE.md.

## [2.30.0] - 2026-12-04

### Added

- Render server: `ccstatusline-client`, used as Claude Code's status line command in place of `ccstatusline`, draws through a ccstatusline that keeps running (`ccstatusline --serve`), so a draw no longer starts Node. The client starts the server and draws on its own whenever the server can't answer (or `socat` is missing); the server exits after ten idle minutes and after a rebuild. `just install` links the client beside `ccstatusline`. Opt-in; see Render Server in docs/USAGE.md.

## [2.29.0] - 2026-12-04

### Changed

- The status line starts faster, about 40 ms less CPU per draw (16%). The network code loads only for a request (importing it loaded Node's fetch client, undici, on every draw), the build is minified and leaves out zod's translated error messages, and Node's compile cache keeps the compiled bundle in `~/.cache/ccstatusline/compile-cache` between draws. Set `NODE_DISABLE_COMPILE_CACHE=1` to turn the cache off.

## [2.28.1] - 2026-12-03

### Changed

- SSH Connection's Nerd Font icon is U+F1616 (󱘖) instead of nf-md-ssh; `g` still sets another.

## [2.28.0] - 2026-12-03

### Added

- `bun run bench` and `docs/BENCHMARKS.md`: what a status line process costs, what that comes to
  at each refresh interval, and each phase's and widget's share, from `CCSTATUSLINE_PROFILE=FILE`,
  which makes each render append its timings to FILE.

## [2.27.1] - 2026-12-03

### Fixed

- Test Progress's layout part in a session Claude Code's daemon runs, where the status line gets
  no `TMUX_PANE`: it takes the pane running `claude` in the session's directory, and shows
  `(none)` when no pane is or `(2 sessions)` when several are, instead of leaving the layout out.

## [2.27.0] - 2026-12-03

### Added

- Bar animation speed: `slow`, `normal` or `fast` (a step every other draw, one, or two), per
  widget or for every bar, in the bar style editor and Global Overrides (`barSpeed`).
- The bar style editor's sample is the widget itself, with its bar at the widget's own width; a
  Sample width row tries other widths without saving them. A widget whose mode draws no bar gets a
  plain sample bar.

### Fixed

- Animated bars move one step each time the status line is drawn. They took their step from the
  clock in half seconds, so at a refresh interval of several seconds they jumped by a varying
  number of steps, and `edge` could miss its flash every time.

### Changed

- The line editor's preview and the bar style editor's sample move a step every refresh interval
  Claude Code is set to (10 seconds when none is set), as the status line does.

## [2.26.0] - 2026-12-03

### Added

- Git Branch and Git Ahead/Behind work in a directory dotbare tracks, outside any git repo: they
  answer for the dotbare repository, in a color of their own (bright yellow; `p` changes it).
- Git Root Dir: `s` cycles `root (sub)`, the subfolder alone and off; `p` colors the repo's root
  name, the dotbare name (bright yellow) and the subfolder (bright cyan) apart.
- Test Progress field lists: `F` sets which fields show while no run goes and while one runs
  (layout, bar, progress, passed, failed, skipped, total, percent, result, age), each with its own
  separator; a field with nothing to show drops out with its separator. The defaults show what it
  showed before.
- Bar animations `bounce`, `pulse`, `flow` and `edge` beside `shimmer`, and a highlight color they
  brighten toward (presets or any hex color). The line editor's preview and the bar style editor's
  sample animate.
- Bar gradients: your own stops typed in the bar style editor (`x`, e.g. `#22c55e,#eab308,#ef4444`),
  a Reverse setting, and twelve presets made for bars: ocean, sunset, fire, ice, forest, aurora,
  candy, neon, viridis, magma, heat and mono.
- Project Version colors its `+N` tag distance (yellow) and `*` unreleased mark (bright red) apart;
  `p` changes them.
- Tab moves between Configure Line and Configure Colors for the same line, keeping the widget.

### Changed

- `barAnimate` takes an animation name; `true` stays `shimmer`. Git Root Dir's `dotbareColor` and
  `hideSubproject` are still read, and replaced when the widget is edited.

## [2.25.0] - 2026-12-03

### Added

- Threshold colors: `T` in the line editor gives a numeric widget color stops, so its color follows
  its number (Context % green below 50, yellow to 80, red from 80), in hard steps or blended between
  stops at 256 colors and truecolor. Every widget that shows one number offers them; used
  percentages and Cache Hit Rate start from presets, flipped for a percentage counted as left. A
  threshold color stands over a Powerline theme's; the global foreground override still wins.
  Stored as `metadata.thresholds` (`"0:green,50:yellow,80:red"`) and `metadata.thresholdBlend`.
- `ccstatusline --help` (or `-h`), a man page (`man ccstatusline`) and bash and zsh completions,
  covering the options, the test views and the environment variables; `just install` installs the
  man page and completions under `~/.local/share` (`just install-docs` on its own).

## [2.24.1] - 2026-12-02

### Added

- `--test-view notify` and `/ccstatusline:tests notify`: test-progress's notify layout (no pane,
  a notifyd notification follows the run); `next` steps side, bottom, compact, notify, off.

### Fixed

- Project Version finds the manifest from a working directory reached through a symlink, reads a
  JSON manifest saved with a byte-order mark instead of skipping to the parent's version, and
  recognizes a TOML header followed by a comment (`[package] # main crate`).
- SSH Connection falls back to `SSH_CLIENT` when `SSH_CONNECTION` is exported but empty.

### Changed

- SSH Connection and Test Progress's layout part keep what they ask tmux for 5 seconds, shared by
  the status line refreshes in between, instead of starting a tmux client on every render.
- In the Test Progress bar width editor the first digit typed replaces the value shown, instead of
  being appended to it.
- `just bump patch|minor|major|X.Y.Z` (scripts/bump-version.ts) sets the version in package.json
  and both plugin manifests and moves the [Unreleased] changelog entries into the new version.

## [2.24.0] - 2026-12-02

### Added

- Test Progress part colors (`p`): ✓ green and ✗ red by default, and a color of its own for the
  test numbers, the time since and the layout; Space in the editor turns them all off.
- Test Progress time since (`t`): `12m ago`, `12m`, or left out.
- Test Progress bar options: `b` now cycles off, while running, and always, which keeps the bar
  after the run as the passed/failed share in the ✓ and ✗ colors; `w` sets its width (1-40),
  `n` shows the bar without the counts it stands for, and `s` drops its brackets.
- Test Progress layout part (`l`, off by default): the test-progress layout a run started here
  would open, short (`side`) or long (`pane side`), the default side pane included.

### Changed

- Test Progress no longer names the pane mode on its own: turn on the layout part (`l`) to show it.
- A bar's color codes are written once per run of cells in one color, not once per cell.

## [2.23.0] - 2026-12-02

### Added

- Project Version widget: the project's version, e.g. `v2.22.0`, from the nearest
  `package.json`, `Cargo.toml`, `pyproject.toml`, `composer.json`, `deno.json`, `VERSION` or
  `version.txt` up to the repository root, or from the latest version tag. It can add the commits
  since the tag (`v2.22.0+3`), mark a version not tagged yet (`v2.23.0*`), and name its source.

## [2.22.0] - 2026-12-02

### Added

- SSH Connection widget: shows when the session is reached over SSH, as an icon, the host,
  `user@host` or the client's address, and nothing when local. Inside tmux it reads the tmux
  session's `SSH_CONNECTION`, which tmux updates on each attach, so a long-lived session
  reattached from elsewhere reports how it is reached now.
- Remote Control Status: `name` and `icon-name` formats show the session's name while remote
  control is attached, and an `off` hide state makes the widget appear only while attached.

### Fixed

- The plugin and marketplace manifests carry the release version again; 2.21.0 left them at
  2.20.3.

## [2.21.0] - 2026-12-02

### Added

- `--test-view` and `/ccstatusline:tests` know test-progress 1.4.0's layouts: `side` (the
  default pane, by name), `bottom` (the live view below, half the height) and `next` (side,
  bottom, compact, off in turn). The Test Progress widget names `bottom` like the others.

### Changed

- With test-progress installed, setting a mode runs `test-progress layout`, so a test pane already
  open is laid out again at once, still showing its run; without it, the tmux option is set here
  as before. Describing the mode names the default pane `side`.

## [2.20.3] - 2026-12-02

### Fixed

- Last Turn Cost's average no longer divides a resumed session's restarted total by every prompt
  in the transcript: once the widget sees the total start from zero again, it averages over the
  turns since. A session first seen after a resume still averages over all of them.
- A Custom Text or Custom Symbol set to hide with its merge target keeps its columns as blanks when
  that target keeps its own space through a minimum or sticky width, so the line no longer shifts.
- The account-email and hook-dispatch tests, which spawn processes, get 30 seconds instead of 5, so
  they no longer time out on a loaded machine.

### Changed

- The README's fork section covers the widgets and options added since 2.13.0.

## [2.20.2] - 2026-12-02

### Changed

- The status line no longer parses the whole transcript on every render: it saves the scan's
  state per transcript in `~/.cache/ccstatusline/transcript-scans/` (pruned after a week) and
  parses only the lines appended since. On an 18-94 MB transcript a render's scan drops from
  150-650 ms to 13-40 ms, and to a few ms when nothing was appended. A replaced, shortened or
  rewritten transcript, a new release, or a change in which widgets need the transcript starts a
  full scan again.

## [2.20.1] - 2026-12-02


### Fixed

- Active Subagents counts only the agents in the session's own folder, never a `subagents` folder
  beside the transcripts that other sessions of the project would share.
- A widget cut to its maximum width at a wide character (such as CJK text) is padded back to that
  width, so it no longer flickers by a column. A `maxWidth` with a fraction or a negative in
  `settings.json` reads as the nearest whole width. The docs and the Sticky Width Hold menu say
  that a hold of `0` holds nothing, and name the per-session `sticky-widths/` folder.

## [2.20.0] - 2026-12-02

### Added

- Progress bar styles for every bar: `block`, `half`, `thin`, `line`, `shaded`, `smooth` (eighths
  of a cell), `dots`, `squares`, `braille` and `ascii`, plus a position gradient (`traffic` green
  to red, or any gradient preset) and a shimmer that sweeps the bar while its value is changing.
  `B` in the line editor sets them per widget; Global Overrides `(r)` sets them for all bars. A
  bar's `p` mode still sets its length and brackets, and without a style each mode looks as before.
- Test Progress `b` adds a 10-cell bar of the tests done while a run goes.

### Changed

- Test Progress leaves out the pane mode while it is the default, and shows nothing when there is
  no run besides; `off`, `compact` and `verbose` still show.

## [2.19.0] - 2026-12-02

### Added

- Git Root Dir adds the nearest directory below the root that has its own `CLAUDE.md` or
  `.claude/CLAUDE.md` in parentheses, such as `.shell (todo-progress)`, also from deeper inside
  it and in dotbare projects. `s` in the line editor turns it off.

## [2.18.1] - 2026-12-02


### Fixed

- When the usage data has no reset time, only one session at a time scans recent transcripts for
  the 5-hour block start; the others show no block until it has written its answer. A scan lock
  left by a killed process is taken over after 5 minutes. Upstream issue #839.
- Last Turn Cost keeps one file per session (`~/.cache/ccstatusline/turn-costs/`), so another
  session's write can no longer leave a stale total that the next turn is charged for, and a
  late render can no longer lower a turn's recorded total.
- Sticky widths are kept in one file per session (`~/.cache/ccstatusline/sticky-widths/`), written
  only when a width grows or its hold runs out, so two sessions rendering at once no longer drop
  each other's held widths and a steady line no longer rewrites the cache on every render.

## [2.18.0] - 2026-12-02

### Added

- Width options for every widget, so values that change length or widgets that come and go no
  longer shift the rest of the line. `W` in the line editor sets a minimum width, a sticky width
  (the widest the widget has been lately, held for 5 minutes by default, set under Configure
  Status Line), which side the padding goes on, and a maximum width cut at the end, the start or
  with no marker. A padded widget with nothing to show keeps its space as blanks.

## [2.17.0] - 2026-12-02

### Added

- API Time Share widget: the share of the session's clock time spent waiting on the model,
  `API: 42%`, from the durations Claude Code reports.
- Last Turn Cost widget: what the latest turn cost next to the session's average per turn,
  `Turn: $0.42 (avg $0.18)`. It records the session total per turn in
  `~/.cache/ccstatusline/turn-costs.json`, so a turn that began before it was shown has no cost
  until the next prompt; `a` hides the average.
- Tool Usage Summary widget: the tools Claude called most in the main conversation,
  `Read 30 · Edit 12 · Bash 5`; `n` sets how many (1 to 6).
- Active Subagents widget: how many of the session's subagents are running now, `2 agents`, from
  the agent files beside the transcript; one silent for 10 minutes no longer counts.

## [2.16.0] - 2026-12-02

### Added

- Test Progress says how long ago a finished run ended (`✓4712 · 12m ago`), and its new `stale-run`
  hide state hides the widget once the latest run ended over 30 minutes ago. A run that was killed
  is dated by when its events were last written.

## [2.15.8] - 2026-12-02

### Changed

- The 256-color grid and the Thinking Effort level-color editor take vim's h/j/k/l as arrow keys,
  like the rest of the TUI. The custom color prompt still types the letters.

## [2.15.7] - 2026-11-28

### Fixed

- ink's `ws` dependency is 8.21.0, which fixes two published advisories in 8.19.0. It only loads
  in the TUI with `DEV=true`.

## [2.15.6] - 2026-11-28

### Fixed

- Git Root Dir outside a git repo no longer runs up to two git commands on every render to find a
  dotbare directory: the answer is kept per directory in `~/.cache/ccstatusline` while the dotbare
  index is unchanged, for the git cache TTL. The lookup also asks git about the directory alone
  instead of listing every file below it, which could overflow its output buffer.

## [2.15.5] - 2026-11-28

### Changed

- The Powerline separator and cap presets come from one list, so a glyph has one name everywhere:
  the caps that read Lower Triangle and Diagonal are Backward and Forward Slant, and the Triangle and
  Round caps say Left or Right. A test fails if a list repeats a glyph.

## [2.15.4] - 2026-11-28

### Changed

- The Minimal and Pure style descriptions say their widgets are space-separated; they claimed no
  separators.

## [2.15.3] - 2026-11-28

### Changed

- `just install-check` also fails, naming the reason, when the build's version differs from
  package.json or a file in src/, package.json or bun.lock is newer than the build, so deploy
  rebuilds a stale install.

## [2.15.2] - 2026-11-28

### Fixed

- A host that writes the status JSON but never closes the pipe no longer leaves ccstatusline
  running: it renders what arrived after 5 seconds (`CCSTATUSLINE_STDIN_TIMEOUT_MS` changes it).
  Based on upstream PR #548, keeping Bun's own stdin reader, which upstream's version replaced and
  which input written in one go (as hooks send it) needs.

## [2.15.1] - 2026-11-28

### Fixed

- Input, Output and Total Speed no longer count a forked subagent's opening copy of the response
  that started it, which read 2-3x the real rate as a fork started (upstream PR #820).

## [2.15.0] - 2026-11-28

### Added

- Turns Until Compaction widget: `Compact in: ~6 turns`, the room left under the usable window divided
  by the median context growth of your last 5 turns since the last compaction. A turn is one of your
  prompts and every tool call answering it; task notifications and messages from other sessions count
  toward the turn they arrive in. It shows `compact due` at the window, nothing until 2 turns have
  finished, and has a `far` hide state for estimates past 20 turns.

## [2.14.0] - 2026-11-28

### Added

- Test progress pane modes: `ccstatusline --test-view [off|compact|verbose|default] [--global]`, and
  the plugin's `/ccstatusline:tests` command, set the `@test_progress_pane` tmux option that
  test-progress (shell 0.153.0 or later) reads to lay out its pane: `compact` is 4 rows below the
  Claude pane with the progress bar, `verbose` half the width beside it with every test. It is set
  per pane, so each Claude session keeps its own, or as the global default.
- Test Progress widget: the pane mode a test run would use and the project's latest run, e.g.
  `Tests: compact · 1179/4716 ✗2` while it runs and `✓4712` after.

## [2.13.2] - 2026-11-28

### Added

- `just test` runs the suite through test-progress when it is installed (kept runs, a live pane with
  `TEST_PROGRESS_MODE=pane`), or plain `bun test` otherwise. Arguments go to `bun test`.

## [2.13.1] - 2026-11-28

### Fixed

- Cache Timer's cold glyph is now `🧊` instead of `❄️`, and the Terminal Width Cache TTL menu entry
  uses `💻` instead of `🖥️`. The old ones are narrow characters made emoji by a variation selector:
  tmux (with `variation-selector-always-wide`) counts them 2 columns but Alacritty draws 1, so the
  tmux pane border beside a status line showing them stepped one column left. A cold glyph you set
  yourself is kept.

## [2.13.0] - 2026-11-28

### Added

- Session Lines Changed widget: the lines Claude added and removed this session, `(+156,-23)`, as
  Claude Code reports them. Unlike Git Changes it counts Claude's edits, not the working-tree diff.
  It shows nothing until Claude Code reports the counts, has a raw mode without the parentheses and
  a `zero` hide state, and its `g` signs are shared with Git Changes.

## [2.12.0] - 2026-11-28

### Changed

- The fork's own settings changes are now counted in a `forkVersion` key, apart from upstream's
  `version`, so a future upstream format change can't be skipped or collide with the fork's. Existing
  settings at the fork's version 5 or 6 are renumbered (to `version` 4 with `forkVersion` 1 or 2) on
  their first load, with the original kept as `settings.json.v6.bak`; nothing else in them changes.
  Exports from before this still import.

## [2.11.1] - 2026-11-27

### Fixed

- Context widgets no longer read 0% on a resumed chat: Claude Code reports all-zero usage until
  the chat's next API call, and the widgets now fall back to the transcript until then
  (upstream PR #837).
- A failed, slow or very large `git status` no longer reads as a clean tree: Git Clean Status and
  the staged/unstaged/untracked counts show nothing instead of a check mark or 0, output up to
  64 MiB is read, a cached git failure is retried after 5 seconds under Git Cache TTL 0, and JJ
  Changes shows its no-jj placeholder when `jj diff` fails (upstream PR #822).
- Git Conflicts, Changes, Insertions and Deletions count the whole repository when the session is in
  a subdirectory or `diff.relative` is set, and Git Untracked Files counts each file in a new
  directory instead of the directory as one (upstream PR #823).
- The Rainbow and Bubble styles no longer draw bare segments with no Powerline theme set: a widget
  without a background color of its own takes the next nord-aurora color, and widgets with one keep
  it. Picking a theme, Custom included, turns this off.

## [2.11.0] - 2026-11-27

### Added

- Upstream merged through 2.2.34: the Extra Usage Today widget, a 256-color picker grid in Edit Colors
  (`a`, at 256 colors and truecolor), brackets and per-level colors for Thinking Effort, and Zed as an
  IDE link mode for Current Working Dir and Git Root Dir.
- Context Bar has a thin `line` display mode; `p` now cycles medium, full, short and line bars, and the
  label modes (`l`) apply to it too.

### Fixed

- Upstream fixes through 2.2.34: emoji kept whole in editors and abbreviated paths, Nerd Font icons
  aligned in Ghostty and kitty, usage widgets refresh in idle sessions, Configure Status Line opens
  before an install, settings-write failures are reported, and update checks honor proxies and deadlines.
- The usage percent widgets keep their longer explanations after upstream folded them into one class.
- A read-only `settings.json` is no longer replaced by the atomic save: the save fails and is reported,
  as upstream now expects, instead of quietly overwriting a file you protected.
- Extra Usage Today has a longer explanation in the widget picker.
- Thinking Effort's new color editor no longer pulls ink into every status line render.
- Menus keep their highlight when their item count changes, as upstream does, without losing the
  fork's guard against fast keypresses pulling the cursor back.

## [2.10.0] - 2026-11-14

### Added

- `just install`: dependencies from `bun.lock`, `bun run build`, then `~/.local/bin/ccstatusline` (or
  `$XDG_BIN_HOME`) linked to `dist/ccstatusline.js`; it refuses to replace a file that is not a link.
  `just install-check` exits 1 when the build or the link is missing. `~/.shell`'s
  `deploy --with repos` runs them on each host.

## [2.9.0] - 2026-11-04

### Added

- Git Root Dir works in directories tracked by dotbare: outside any git repo it shows the project's name in its own color instead of "no git". Set `metadata.dotbareColor` to change the color.

## [2.8.8] - 2026-11-04

### Fixed

- Saving Claude Code's settings replaces the file in one step, so a crash or a read during the save can't see a truncated file. Symlinks and file permissions are kept.

## [2.8.7] - 2026-11-04

### Fixed

- Manage Installation no longer offers Check for Updates for a self-managed install such as a local build, where it would offer to replace the build with upstream's npm package.
- The plugin wizard uses the local `ccstatusline` command instead of installing upstream's npm package.

## [2.8.6] - 2026-11-04

### Changed

- The Bun version is pinned to 1.3.11 through `packageManager`, for CI and local work alike.
- TODO.md is tracked, and `.claude/settings.local.json` is ignored.

### Added

- A test that fails if the four places holding the version disagree.

## [2.8.5] - 2026-11-04

### Added

- Direct tests for the small widgets, the confirm, label, import and export dialogs, the widget style selector and a few utilities. Nothing changes for users.

## [2.8.4] - 2026-11-04

### Changed

- The stated minimum is now Node.js 20, the minimum ink supports. The old claim of Node.js 14 was wrong: the build can't parse there.

## [2.8.3] - 2026-11-04

### Fixed

- Tests no longer fail on a busy machine: TUI tests wait long enough for a keypress to reach the parent screen, and the usage tests that spawn subprocesses get a 30s limit.

## [2.8.2] - 2026-11-04

### Changed

- README and USAGE cover the fork's work through 2.8.2: widget style order, separator presets, tri-state overrides, Context Bar labels, vim keys, quit with q and the local install option. USAGE had the old clone key, `k`; it's `y`.

## [2.8.1] - 2026-11-04

### Changed

- Rendering the status line no longer loads the TUI's ink library, which makes each refresh about 100ms faster.

## [2.8.0] - 2026-11-04

### Added

- Press q on the main menu to quit. With unsaved changes it asks whether to save, discard or keep editing; otherwise it exits straight away.

## [2.7.1] - 2026-11-04

### Fixed

- Menus no longer jump back a line when you press keys quickly. The position a menu had just reported could come back after a newer keypress and overwrite it.

## [2.7.0] - 2026-11-03

### Added

- From upstream through 2.2.33: Block Forecast, Block Limit Timer, Weekly Limit Timer, Weekly Fable Limit Timer, Cache Misses, Last Cache Miss, Cache Miss Tokens, Cache If Cold, Extra Usage Limit and Fast Mode widgets.
- Longer explanations for the new usage and cache widgets.

### Changed

- From upstream: status lines take their width from `CCSTATUSLINE_WIDTH`, then the `COLUMNS` Claude Code sets, then a terminal probe, and use the full width minus 5 columns.
- The widget picker leaves room for each widget's longer explanation, so it stays within the terminal height.

### Fixed

- From upstream: token and speed metrics count each API response once, context percentage leaves out output tokens, and stale usage windows and outdated service status are no longer shown as current.

### Removed

- From upstream: the Terminal Width options (full, full minus 40, full until compact). Existing `flexMode` and `compactThreshold` settings are ignored.

## [2.6.0] - 2026-10-21

### Added

- Vim navigation in the TUI: j/k move up and down in lists, menus and move modes, and h/l cycle wherever left and right do (colors, separators, number formats). Text entry, search and the widget picker still treat these letters as typed input.
- Longer explanations under the description in the widget list and picker, for the context, token, cache, speed, usage, timer and cost widgets.

### Changed

- Widget list: clone moves from k to y. Widgets keep their own h and l keybinds there.
- Hex color entry moves from h to x in Colors and the separator editor.

## [2.5.0] - 2026-10-21

### Added

- Context Bar label modes: an (l)abels key cycles full, percent, tokens and none, independently of the (p) bar mode.
- "Use existing local install" in the install menu: it writes the bare `ccstatusline` command to Claude settings and skips the package manager. It is disabled when `ccstatusline` is not on PATH.
- Everything from upstream through 2.2.32, merged into the fork.

### Changed

- Global color overrides: `none` now forces no color (transparent background, terminal default foreground) instead of behaving like disabled.
- The Pure widget style strips backgrounds, matching its description.
- Tokens Cache Read and Tokens Cache Creation are replaced by upstream's Cache Read and Cache Write. A settings migration rewrites existing items and keeps what they showed.

## [2.4.0] - 2026-10-20

### Added

- More than 30 powerline separator presets (thin rounds, blocks, slants, flames, waveforms) with matching start and end caps. Left-facing characters invert their background automatically.

### Changed

- Global foreground and background overrides cycle through disabled, none and colors.
- The widget style selector lists styles in the order minimal, pure, slashed, classic, bubble, rainbow.

### Fixed

- Lint and test failures left by 2.3.0.

## [2.3.0] - 2026-03-17

### Added

- `widgetStyle` setting with six presets (classic, bubble, slashed, minimal, rainbow, pure) that control separators, padding and rendering mode, plus a selector in the TUI.
- Tokens Cache Read, Tokens Cache Creation and Transcript Path widgets.
- Claude Code plugin with a `/ccstatusline` setup wizard.

### Changed

- Settings schema moves to v4, with a migration from earlier versions.
