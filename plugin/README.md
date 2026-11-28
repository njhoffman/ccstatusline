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

`/ccstatusline:tests [off|compact|verbose|default] [--global]` shows or sets the layout of the pane test-progress (from the `~/.shell` dotfiles) opens for test runs from this Claude pane: `compact` is a few rows below it with the progress bar, `verbose` a half-width pane listing every test. Without a mode it shows the current one. It runs `ccstatusline --test-view`, so the local build has to be on your `PATH`.

## Reconfiguration

- Run `/ccstatusline` again to reconfigure
- Run `ccstatusline` for the full interactive TUI
