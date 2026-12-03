import * as fs from 'node:fs';
import { performance } from 'node:perf_hooks';

// CCSTATUSLINE_PROFILE=FILE: each piped render appends one JSON line to FILE
// with where its time went: how long the process took to reach main (Node
// starting and the bundle loading), each phase, and each widget's render.
// scripts/bench.ts reads these. Without the variable nothing is timed.

export const PROFILE_ENV = 'CCSTATUSLINE_PROFILE';

export interface WidgetTiming {
    type: string;
    id: string;
    ms: number;
}

export interface RenderProfile {
    // Milliseconds since the process started, when main began
    boot: number;
    phases: Record<string, number>;
    widgets: WidgetTiming[];
    // Milliseconds since the process started, when the profile was written
    total: number;
}

let profile: RenderProfile | null = null;
let phaseStart = 0;

function profilePath(env: NodeJS.ProcessEnv = process.env): string | null {
    const value = env[PROFILE_ENV];
    return value === undefined || value === '' ? null : value;
}

/** Starts a profile when CCSTATUSLINE_PROFILE is set: call as main begins. */
export function startProfile(env: NodeJS.ProcessEnv = process.env): void {
    if (!profilePath(env)) {
        profile = null;
        return;
    }
    const now = performance.now();
    profile = { boot: now, phases: {}, widgets: [], total: 0 };
    phaseStart = now;
}

/** Ends the phase running since the last mark (or the start) under this name. */
export function markPhase(name: string): void {
    if (!profile) {
        return;
    }
    const now = performance.now();
    profile.phases[name] = (profile.phases[name] ?? 0) + now - phaseStart;
    phaseStart = now;
}

/** Runs a widget's render, timing it while profiling. */
export function timeWidget<T>(widget: { type: string; id: string }, render: () => T): T {
    if (!profile) {
        return render();
    }
    const start = performance.now();
    try {
        return render();
    } finally {
        profile.widgets.push({ type: widget.type, id: widget.id, ms: performance.now() - start });
    }
}

/** Appends the profile to the file CCSTATUSLINE_PROFILE names; a write that fails is dropped. */
export function writeProfile(env: NodeJS.ProcessEnv = process.env): RenderProfile | null {
    const file = profilePath(env);
    if (!profile || !file) {
        return null;
    }
    profile.total = performance.now();
    const written = profile;
    try {
        fs.appendFileSync(file, `${JSON.stringify(written)}\n`);
    } catch {
        // Profiling must never break the status line
    }
    profile = null;
    return written;
}
