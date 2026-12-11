---
description: Show or set the test-progress pane mode for this Claude pane (right, bottom, left, top, compact-bottom, compact-top, verbose, notify, off, default, next, toggle)
argument-hint: "[right|bottom|left|top|compact-bottom|compact-top|verbose|notify|off|default|next|toggle] [--global]"
allowed-tools: Bash(ccstatusline --test-view:*)
---

!`ccstatusline --test-view $ARGUMENTS 2>&1`

The line above is the result of `ccstatusline --test-view`, which sets or shows the tmux option test-progress reads to lay out its pane (through `test-progress layout` when it is installed, which also lays an open test pane out again): `right` is the live view beside this pane (the default), `left` the same on the left, `bottom` and `top` the live view below or above at half the height, `compact-bottom` and `compact-top` 4 rows with the test, its file and the progress bar, `verbose` a half-width pane beside listing every test, `notify` no pane but a notifyd notification following the run (its count, the test running, a Stop button, then Watch, Rerun and Log buttons), `off` no pane, `default` clears this pane's setting, and `next` steps through right, bottom, left, top, compact-bottom, compact-top, notify and off. `toggle` closes the open test pane, or opens it again. `--global` sets the default for every pane instead.

Repeat that result to the user in one line, and do nothing else. If it is an error or usage message, show it as it is.
