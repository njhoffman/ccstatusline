---
description: Show or set the test-progress pane mode for this Claude pane (off, compact, verbose, default)
argument-hint: "[off|compact|verbose|default] [--global]"
allowed-tools: Bash(ccstatusline --test-view:*)
---

!`ccstatusline --test-view $ARGUMENTS 2>&1`

The line above is the result of `ccstatusline --test-view`, which sets or shows the tmux option test-progress reads to lay out its pane: `compact` is a few rows below this pane with the progress bar, `verbose` is a half-width pane beside it listing every test, `off` opens no pane, and `default` clears this pane's setting. `--global` sets the default for every pane instead.

Repeat that result to the user in one line, and do nothing else. If it is an error or usage message, show it as it is.
