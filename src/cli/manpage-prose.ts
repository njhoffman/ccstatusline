// Sections of ccstatusline(1) that --help leaves out, in roff: cli/manpage.ts
// puts them after the switches.
export const MANPAGE_PROSE = String.raw`
.SH THE EDITOR
Lists move with the arrow keys or
.BR j / k ,
and
.BR h / l
cycle wherever left and right do.
In the line editor,
.B a
and
.B i
add and insert widgets,
.B d
deletes one,
.B Enter
moves it,
.B r
toggles raw value,
.B e
edits its label,
.B .\&
cycles number precision,
.B m
merges it with the next,
.B h
picks when it hides,
.B W
sets its width,
.B B
its bar style, and
.B T
its threshold colors.
.B Tab
moves between the line editor and the color editor for the same line.
.B q
on the main menu quits, asking first when there are unsaved changes.
.SH THRESHOLD COLORS
A widget that shows one number can take its color from it.
Its stops, each a value and a color, live in the widget's
.B metadata.thresholds
as comma-separated
.IB value : color
pairs, such as
.BR 0:green,50:yellow,80:red .
From a stop's value up to the next stop the widget shows that stop's color,
and below the first stop the first stop's.
With
.B metadata.thresholdBlend
set to
.BR true ,
the color blends from stop to stop at 256 colors and truecolor; 16 colors keep
the steps.
Values are in the units the widget shows: percentages as 0 to 100, dollars,
tokens, tokens per second, minutes for timers (seconds for Cache Timer), counts.
Percent widgets, Cache Hit Rate, the limit timers, Cache Timer and Test Progress
offer presets.
A threshold color stands over a Powerline theme's, and the global foreground
override stands over it.
`.trim();
