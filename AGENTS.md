# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

ccstatusline is a customizable status line formatter for Claude Code CLI that displays model info, git branch, token usage, and other metrics. It functions as both:
1. A piped command processor for Claude Code status lines
2. An interactive TUI configuration tool when run without input

## Development Commands

```bash
# Install dependencies
bun install

# Run in interactive TUI mode
bun run start

# Test with piped input (use [1m] suffix for 1M context models)
echo '{"model":{"id":"claude-sonnet-4-5-20250929[1m]"},"transcript_path":"test.jsonl"}' | bun run src/ccstatusline.ts

# Or use example payload
bun run example

# Build for npm distribution
bun run build   # Creates dist/ccstatusline.js for Node.js 20+

# Benchmark the built status line (startup, refresh intervals, each widget); see docs/BENCHMARKS.md
bun run build && bun run bench

# Run tests
bun test

# Run the full suite through test-progress (kept runs, per-test progress); args go to bun test
just test
TEST_PROGRESS_MODE=pane just test   # under Claude Code's Monitor tool

# Run tests in watch mode
bun test --watch

# Lint and type check
bun run lint      # Runs TypeScript type checking and ESLint without modifying files

# Apply ESLint auto-fixes intentionally
bun run lint:fix

# Build and link into ~/.local/bin, with the man page and completions (Justfile)
just install
just install-docs    # the man page and completions alone, from the existing build

# Release version: package.json, both plugin manifests and CHANGELOG.md's [Unreleased]
just bump patch      # or minor, major, X.Y.Z; never edit the versions by hand
```

## Architecture

The project has dual runtime compatibility - works with both Bun and Node.js:

### Core Structure
- **src/bin.ts**: The built entry (dist/ccstatusline.js): turns on Node's compile cache, then imports src/ccstatusline.ts
- **src/ccstatusline.ts**: Main entry point that detects piped vs interactive mode
  - Piped mode: `runPiped` in src/piped.ts parses the JSON from stdin and returns the status line as text
  - Interactive mode: Launches React/Ink TUI for configuration
- **src/cli/** (this fork): `--help` and the `help`, `completion`, `doctor` and `manpage` commands, all rendered from `src/cli/spec.ts`; src/bin.ts sends them there (`wantsCli`) before the status line loads. `help widgets` and `help widget TYPE` (src/cli/widget-pages.ts) are made from the widgets themselves and load them only when asked, as the completion scripts do; `doctor` (src/cli/doctor.ts) shares its install check with `just install-check` (src/utils/install-check.ts). After changing the spec run `just cli-docs`: src/cli/__tests__/cli.test.ts fails while docs/ccstatusline.1, completions/ or README.md's usage block differ from it
- **Render server** (the TUI's local install uses it when socat is there): `dist/ccstatusline-client` sends each draw over a Unix socket to `ccstatusline --serve` (src/utils/render-server.ts). On Linux with a C compiler, scripts/build.ts compiles `src/ccstatusline-client.c` into it (statically linked where it can) and copies the sh script `src/ccstatusline-client` beside it as `dist/ccstatusline-client.sh`: the compiled client sends a draw to a running server itself and execs the script for everything else (no server yet, a server that can't draw or answers too late, arguments other than a draw's). Elsewhere, or with `CCSTATUSLINE_PORTABLE=1` (prepublishOnly sets it, so a published build runs on other machines), `dist/ccstatusline-client` is the script alone, which reaches the server through socat. The server runs `runPiped` in the client's environment and directory, one request at a time, and falls back to a normal run when it can't. One process renders for every session, so module state that outlives a render must be reset in `resetRunState` (src/utils/run-state.ts) or listed as safe to share in src/utils/__tests__/run-state.test.ts, which fails on any it doesn't know; src/__tests__/render-server-parity.test.ts compares served and fresh renders

### TUI Components (src/tui/)
- **index.tsx**: Main TUI entry point: supplies ink to the widget wrapper (see "ink in widgets") and exports `runTUI`
- **App.tsx**: Root component managing navigation and state
- **components/**: Modular UI components for different configuration screens
  - MainMenu, LineSelector, ItemsEditor, ColorMenu, GlobalOverridesMenu
  - PowerlineSetup, WidgetStyleSelector, TerminalOptionsMenu, QuitPrompt, StatusLinePreview

### Utilities (src/utils/)
- **config.ts**: Settings management
  - Loads from `~/.config/ccstatusline/settings.json`
  - Handles migration from old settings format
  - Default configuration if no settings exist
- **renderer.ts**: Core rendering logic for status lines
  - Handles terminal width detection and truncation
  - Applies colors, padding, and separators
  - Manages flex separator expansion
- **powerline.ts**: Powerline font detection and installation
- **claude-settings.ts**: Integration with Claude Code settings.json
  - Respects `CLAUDE_CONFIG_DIR` environment variable with fallback to `~/.claude`
  - Provides installation command constants (NPM, BUNX, self-managed)
  - Detects installation status and manages settings.json updates
  - Validates config directory paths with proper error handling
- **colors.ts**: Color definitions and ANSI code mapping
- **bar-style.ts**: Draws every progress bar: styles, gradient and shimmer. Widgets call it through `src/widgets/shared/styled-bar.ts`, which picks the widget's, the global or the mode's style
- **model-context.ts**: Model-to-context-window mapping
  - Window size comes from, in order: the `CCSTATUSLINE_CONTEXT_WINDOW_SIZE` env override, the size Claude Code reports, a size parsed from any model id (e.g. `[1m]`), then a fallback of 200k that `CCSTATUSLINE_CONTEXT_SIZE_FALLBACK` can change
  - Usable tokens are 80% of the window by default, adjusted by Claude Code's auto-compact settings

### Widgets (src/widgets/)
Custom widgets implementing the Widget interface defined in src/types/Widget.ts:

**Widget Interface:**
All widgets must implement:
- `getDefaultColor()`: Default color for the widget
- `getDescription()`: Description shown in TUI
- `getDisplayName()`: Display name shown in TUI
- `getCategory()`: Category it is grouped under in the widget picker
- `getEditorDisplay()`: How the widget appears in the editor
- `render()`: Core rendering logic that produces the widget output
- `supportsRawValue()`: Whether widget supports raw value mode
- `supportsColors()`: Whether widget supports color customization
- Optional: `getDetails()`, `renderEditor()`, `getCustomKeybinds()`, `getHideableStates()`, `supportsNumberFormat()`, `getLabelPrefix()`, `handleEditorAction()`, `getNumericValue()`, `getThresholdPreset()` (opts into threshold colors; needs `getNumericValue()` too), `preservesRenderedColors()`, `colorsOnlyItsRuns()`, `handlesMaxWidth()`, `hasProgressBar()`

**Widget Registry Pattern:**
- Located in src/utils/widgets.ts
- Uses a Map-based registry (`widgetRegistry`) that maps widget type strings to widget instances
- `getWidget(type)`: Retrieves widget instance by type
- `getAllWidgetTypes()`: Returns all available widget types
- `isKnownWidgetType()`: Validates if a type is registered

**Adding a widget:**
1. Write the class in `src/widgets/`, reusing a base class or helper from `src/widgets/shared/` where one fits (see "Widget Implementation" in docs/DEVELOPMENT.md)
2. Export it from `src/widgets/index.ts` and add its type to `WIDGET_MANIFEST` in `src/utils/widget-manifest.ts`
3. Give `getCustomKeybinds()` keys the line editor doesn't take first (`a i d y c r m x` and space) or reserve for shared editors (hide, label, width, refresh, threshold); `src/utils/__tests__/widgets.test.ts` checks this for every widget
4. Add tests in `src/widgets/__tests__/` and describe the widget in docs/USAGE.md

**Available Widgets** (highlights — the full, current list lives in `src/utils/widget-manifest.ts`):
- Model, Version, OutputStyle, VoiceStatus, ClaudeStatus - Claude Code metadata and service-health display
- GitBranch, GitChanges, GitInsertions, GitDeletions, GitWorktree - Git repository status
- TokensInput, TokensOutput, TokensCached, CacheRead, CacheWrite, TokensTotal - Token usage metrics
- ContextLength, ContextPercentage, ContextPercentageUsable - Context window metrics (see model-context.ts above for how the window size is chosen)
- BlockTimer, SessionClock, SessionCost - Time and cost tracking
- CurrentWorkingDir, TerminalWidth - Environment info
- CustomText, CustomCommand - User-defined widgets
- TranscriptPath - Transcript file path display

### Claude Code plugin (plugin/)
The `/ccstatusline` setup wizard (`plugin/skills/ccstatusline/SKILL.md`) and `/ccstatusline:tests` (`plugin/commands/tests.md`), listed in `.claude-plugin/marketplace.json`. Update them when the settings or `--test-view` modes they describe change.

## Key Implementation Details

- **Cross-platform stdin reading**: Detects Bun vs Node.js environment and uses appropriate stdin API
- **Token metrics**: Parses Claude Code transcript files (JSONL format) to calculate token usage. Piped renders resume the scan from the state the last render saved (`src/utils/transcript-scan-cache.ts`, in `~/.cache/ccstatusline/transcript-scans/`) and parse only the lines appended since; a replaced, shortened or rewritten file, another release or runtime, or a scan for other widgets starts over. A collector added to `scanTranscript` must keep its state in `ScanState`, and `src/utils/__tests__/transcript-scan-cache.test.ts` checks incremental against full scans
- **Git integration**: `src/utils/git.ts` runs git through `execFileSync` with an argument array and hardening options (no fsmonitor, no repository-defined filters). Use its helpers, never a shell string; see "Git Commands and Terminal Output" in docs/DEVELOPMENT.md
- **Terminal width management**: Lines use the full width minus 5 columns, taken from `CCSTATUSLINE_WIDTH`, then the `COLUMNS` Claude Code sets, then a terminal probe, and no more than `maxLineWidth` (`CCSTATUSLINE_MAX_WIDTH`); `resolveEffectiveTerminalWidth` in src/utils/renderer.ts is the one place both renderers get it
- **Flex separators**: Special separator type that expands to fill available space
- **Powerline mode**: Optional Powerline-style rendering with arrow separators
- **Custom commands**: Execute shell commands and display output in status line
- **Mergeable items**: Items can be merged together with or without padding
- **Widget styles**: Preset visual themes (classic, bubble, slashed, minimal, rainbow, pure) that control separators, padding, and rendering mode

## Bun Usage Preferences

Default to using Bun instead of Node.js:
- Use `bun <file>` instead of `node <file>` or `ts-node <file>`
- Use `bun install` instead of `npm install`
- Use `bun run <script>` instead of `npm run <script>`
- Build with `bun run build` (scripts/build.ts calls `Bun.build`)
- Bun automatically loads .env, so don't use dotenv

## Important Notes

- **ink@6.2.0 patch**: The project patches ink@6.2.0 with two fixes
  - Backspace on macOS: ink treats `\x7f` (backspace on macOS) as delete key instead of backspace; the patch makes `build/parse-keypress.js` map `\x7f` to backspace
  - Text inserted before a sibling: `insertBeforeNode` in `build/dom.js` returns without marking the text node dirty when it inserts before an existing child, so Yoga keeps the old measured width and the line is cut until something re-measures it, such as the next key. The Custom Command and Link editors render `value.slice(0, cursor)`, the cursor cell and the rest as sibling texts, so input with the cursor at the start (an empty field included) is such an insert. It shows when the line grows past the width laid out for it, such as a paste into an empty field. The patch marks the node dirty the way `appendChildNode` does, as ink 6.8.0 does upstream
  - Applied automatically during `bun install` via `patchedDependencies` in package.json
  - Patch file: `patches/ink@6.2.0.patch`. To change it, run `bun patch ink@6.2.0`, edit `node_modules/ink`, run `bun patch --commit node_modules/ink`, and drop the empty `.bun-tag-*` file entry bun adds to the patch
- **Build process**: Two-step build using `bun run build`
  1. `scripts/build.ts`: Bundles src/bin.ts into dist/ccstatusline.js for Node.js 20+, the minimum that ink supports. The status line starts a Node process per draw, so the build keeps that start cheap: it minifies whitespace and syntax and leaves out zod's locales, and `src/bin.ts` turns on Node's compile cache (`~/.cache/ccstatusline/compile-cache`) before importing `src/ccstatusline.ts`. Load `node:https` through `src/utils/lazy-https.ts`, never with an ES import: importing `node:http(s)` loads undici, about 20 ms a draw. `src/__tests__/piped-mode-imports.test.ts` checks both
  2. `postbuild`: Runs scripts/replace-version.ts to replace `__PACKAGE_VERSION__` placeholder with actual version from package.json
- **ESLint configuration**: Uses flat config format (eslint.config.js) with TypeScript and React plugins
- **Dependencies**: All runtime dependencies are bundled into `dist/`, so the published package needs the whole directory and installs nothing further
- **Type checking and linting**: Run checks via `bun run lint` and use `bun run lint:fix` only when you intentionally want ESLint auto-fixes. Never use `npx eslint`, `eslint`, `tsx`, `bun tsc`, or any other variation directly
- **ink in widgets**: Widgets import `Box`, `Text` and `useInput` from `src/widgets/shared/ink.ts`, never from `ink`, because piped mode loads every widget on each refresh. The TUI entry fills that wrapper in, and bunfig.toml preloads it for tests. `src/__tests__/piped-mode-imports.test.ts` fails if piped mode can reach ink.
- **Lint rules**: Never disable a lint rule via a comment, no matter how benign the lint warning or error may seem
- **Testing**: Tests run with `bun test` and import their API from vitest, which Bun provides; `vi.mock` with a factory isn't limited to one file under Bun, so spy on module namespaces instead. Tests live in `__tests__/` directories alongside the code they cover, including:
  - Model context detection and token calculation (src/utils/__tests__/model-context.test.ts)
  - Context percentage calculations (src/utils/__tests__/context-percentage.test.ts)
  - JSONL transcript parsing (src/utils/__tests__/jsonl.test.ts)
  - Widget rendering (src/widgets/__tests__/*.test.ts)
  - Run the full suite with `just test` (under Monitor: `TEST_PROGRESS_MODE=pane just test`), a single file with `bun test <path>`, or `bun test --watch` for watch mode
  - Test preload: bunfig.toml
  - Manual testing also available via piped input and TUI interaction
