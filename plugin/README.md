# ccstatusline Claude Code Plugin

This directory contains the ccstatusline Claude Code plugin, which provides a `/ccstatusline` setup wizard command and `/ccstatusline:tests`, which sets the test-progress pane mode.

## Installation

```bash
claude plugin add sirmalloc/ccstatusline
```

## Usage

After installing the plugin, run the `/ccstatusline` command in Claude Code to launch the interactive setup wizard. It will guide you through:

1. Checking that the local `ccstatusline` build is on your `PATH`
2. Selecting a widget style (classic, bubble, slashed, minimal, rainbow, pure)
3. Picking a color theme (for bubble/rainbow styles)
4. Configuring widgets
5. Installing to your Claude Code settings

## Test Progress Pane

`/ccstatusline:tests [right|bottom|left|top|compact-bottom|compact-top|verbose|off|default|next|toggle] [--global]` shows or sets the layout of the pane test-progress (from the `~/.shell` dotfiles) opens for test runs from this Claude pane: `right` the live view beside it (the default), `left` the same on the left, `bottom` and `top` the live view below or above at half the height, `compact-bottom` and `compact-top` 4 rows with the test, its file and the progress bar (`footer` and `header` name them too), `verbose` a half-width pane listing every test, `off` no pane, `default` clears this pane's setting, `next` the next of right, bottom, left, top, compact-bottom, compact-top and off, and `toggle` closes the open test pane or opens it again. `--global` sets the default for every pane instead. With test-progress installed it goes through `test-progress layout`, so an open test pane changes at once. Without a mode it shows the current one. It runs `ccstatusline --test-view`, so the local build has to be on your `PATH`.

## Reconfiguration

- Run `/ccstatusline` again to reconfigure
- Run `ccstatusline` for the full interactive TUI
