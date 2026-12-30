import { performance } from 'node:perf_hooks';

// The time a served render has left, and what the render server learns about
// how long widgets take.
//
// A client sends the time it stops waiting (CCSTATUSLINE_CLIENT_DEADLINE, see
// render-server.ts). A slow widget (a custom command or a git widget) whose
// recent renders took longer than the time left, less a reserve for laying the
// line out and writing it, shows its last output instead, and renders again
// once the answer is written: the next draw is fresh, and one slow widget no
// longer pushes every waiting session past its client's wait.

// Time kept back for the rest of the render after the widgets (layout,
// colors, the answer's write): a served render spends a few milliseconds there
export const RENDER_RESERVE_MS = 100;
// Recent renders per widget type that the estimate and the statistics use
const WIDGET_SAMPLES = 50;

/** Widgets that run programs: these show their last output when time is short. */
export function isSlowWidget(type: string): boolean {
    return type === 'custom-command' || type.startsWith('git-');
}

// When this render's client stops waiting (epoch milliseconds); null for a
// render of a process's own, which has no client to keep waiting
let renderDeadline: number | null = null;
type Refresh = () => void;
// Slow widgets this render showed from their last output, to render after the answer
let deferredRefreshes: Refresh[] = [];

// Server-lifetime: each widget type's recent render times, in milliseconds,
// recorded only once the render server turns it on
let collectWidgetTimes = false;
const widgetTimes = new Map<string, number[]>();

/** Clears the deadline and refreshes a render left (resetRunState). */
export function resetRenderBudget(): void {
    renderDeadline = null;
    deferredRefreshes = [];
}

/** The client's deadline for this render (set after resetRunState). */
export function setRenderDeadline(deadline: number | null): void {
    renderDeadline = deadline;
}

export function getRenderDeadline(): number | null {
    return renderDeadline;
}

/** Turns on the record of widget render times: the render server's, for its statistics and the budget. */
export function enableWidgetTimes(): void {
    collectWidgetTimes = true;
}

/** Runs a widget's render, recording how long it took while recording is on. */
export function measureWidget<T>(type: string, render: () => T): T {
    if (!collectWidgetTimes) {
        return render();
    }
    const start = performance.now();
    try {
        return render();
    } finally {
        recordWidgetTime(type, performance.now() - start);
    }
}

export function recordWidgetTime(type: string, ms: number): void {
    const samples = widgetTimes.get(type) ?? [];
    samples.push(ms);
    if (samples.length > WIDGET_SAMPLES) {
        samples.shift();
    }
    widgetTimes.set(type, samples);
}

function median(values: number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? (sorted[middle] ?? 0) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

/**
 * Whether a slow widget of this type should show its last output: the time
 * left before the client's deadline is less than the type's median recent
 * render plus RENDER_RESERVE_MS. Never without a deadline.
 */
export function isBudgetShortFor(type: string, now = Date.now()): boolean {
    if (renderDeadline === null || !isSlowWidget(type)) {
        return false;
    }
    const samples = widgetTimes.get(type);
    const expected = samples && samples.length > 0 ? median(samples) : 0;
    return renderDeadline - now < expected + RENDER_RESERVE_MS;
}

/** Queues a widget's render for after the answer is written. */
export function deferWidgetRefresh(refresh: Refresh): void {
    deferredRefreshes.push(refresh);
}

/** Runs the renders this render deferred; one that throws doesn't stop the rest. */
export function runDeferredRefreshes(): number {
    const refreshes = deferredRefreshes;
    deferredRefreshes = [];
    for (const refresh of refreshes) {
        try {
            refresh();
        } catch {
            // The widget shows its last output until a render succeeds
        }
    }
    return refreshes.length;
}

export interface WidgetTimeStats {
    type: string;
    meanMs: number;
    samples: number;
}

/** Each widget type's mean over its recent renders, slowest first. */
export function getWidgetTimeStats(): WidgetTimeStats[] {
    return [...widgetTimes.entries()]
        .map(([type, samples]) => ({ type, meanMs: samples.reduce((sum, ms) => sum + ms, 0) / samples.length, samples: samples.length }))
        .sort((a, b) => b.meanMs - a.meanMs);
}

/** Forgets the recorded times and turns recording off (tests). */
export function clearWidgetTimes(): void {
    widgetTimes.clear();
    collectWidgetTimes = false;
}
