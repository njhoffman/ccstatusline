import {
    getSessionCacheDir,
    readSessionCache,
    writeSessionCache
} from './session-cache';

// Whether a bar's value moved lately, so an animated bar shimmers only while
// something is happening, and how many times an animated bar has been drawn,
// so it moves one step per status line draw. Each session keeps both per widget.

const ACTIVITY_CACHE_VERSION = 1;
export const BAR_ACTIVE_MS = 30 * 1000;

interface BarActivity {
    value: number;
    changedAt: number;
}

interface SessionBarActivity {
    version: number;
    bars: Record<string, BarActivity>;
    // Draws of each animated bar
    ticks?: Record<string, number>;
}

export function getBarActivityCacheDir(): string {
    return getSessionCacheDir('bar-activity');
}

function readActivity(dir: string, sessionId: string): SessionBarActivity {
    const value = readSessionCache(dir, sessionId) as { version?: unknown; bars?: unknown } | null;
    if (value?.version === ACTIVITY_CACHE_VERSION && typeof value.bars === 'object' && value.bars !== null) {
        const ticks = (value as { ticks?: unknown }).ticks;
        return {
            version: ACTIVITY_CACHE_VERSION,
            bars: value.bars as Record<string, BarActivity>,
            ticks: typeof ticks === 'object' && ticks !== null ? ticks as Record<string, number> : {}
        };
    }
    return { version: ACTIVITY_CACHE_VERSION, bars: {} };
}

export interface BarActivityOptions {
    sessionId: string;
    barId: string;
    value: number;
    now: number;
    cacheDir?: string;
}

/**
 * Records the bar's value and says whether it changed in the last 30 seconds.
 * The first value seen counts as settled; the file is written only on a change.
 */
export function isBarActive(options: BarActivityOptions): boolean {
    const dir = options.cacheDir ?? getBarActivityCacheDir();
    const session = readActivity(dir, options.sessionId);
    const previous = session.bars[options.barId];
    // Tenths of a percent: finer movement is noise
    const value = Math.round(options.value * 10) / 10;

    if (previous?.value !== value) {
        session.bars[options.barId] = { value, changedAt: previous ? options.now : 0 };
        writeSessionCache(dir, options.sessionId, session, options.now);
    }

    const changedAt = session.bars[options.barId]?.changedAt ?? 0;
    return options.now - changedAt < BAR_ACTIVE_MS;
}

export interface BarTickOptions {
    sessionId: string;
    barId: string;
    now: number;
    cacheDir?: string;
}

/** Counts one more draw of an animated bar and returns the count. */
export function advanceBarTicks(options: BarTickOptions): number {
    const dir = options.cacheDir ?? getBarActivityCacheDir();
    const session = readActivity(dir, options.sessionId);
    const ticks = session.ticks ?? {};
    const previous = ticks[options.barId];
    const next = (typeof previous === 'number' && Number.isFinite(previous) ? previous : 0) + 1;
    session.ticks = { ...ticks, [options.barId]: next };
    writeSessionCache(dir, options.sessionId, session, options.now);
    return next;
}
