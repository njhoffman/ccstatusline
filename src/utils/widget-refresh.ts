import { createHash } from 'node:crypto';
import * as fs from 'node:fs';

import type { Settings } from '../types/Settings';
import type { WidgetItem } from '../types/Widget';

import {
    getSessionCacheDir,
    readSessionCache,
    writeSessionCache
} from './session-cache';

// Refresh intervals: how often a widget is rendered again. Claude Code redraws
// the status line every refreshInterval seconds; ccstatusline's own interval
// (settings.refreshSeconds) says how often its widgets actually render, and a
// widget may set a shorter or longer one of its own (metadata.refreshSeconds).
// Claude Code then draws as often as the shortest asks, and on each draw a
// widget whose interval hasn't passed shows what it showed last time. The
// last output of each widget is kept per session, so this works the same with
// a process per draw or through the render server.

export const REFRESH_SECONDS_KEY = 'refreshSeconds';
// The widget also renders again once the session has moved on (the transcript
// grew or changed) since its last render, interval or not
export const REFRESH_ON_ACTIVITY_KEY = 'refreshOnActivity';
export const MIN_REFRESH_SECONDS = 1;
export const MAX_REFRESH_SECONDS = 3600;
// Draws don't land exactly on the interval: one a little early still counts
const DUE_SLACK_MS = 500;
const CACHE_VERSION = 1;

export function parseRefreshSeconds(value: string | undefined): number | null {
    if (value === undefined || !/^\d+$/.test(value)) {
        return null;
    }
    const seconds = Number(value);
    return seconds >= MIN_REFRESH_SECONDS && seconds <= MAX_REFRESH_SECONDS ? seconds : null;
}

/** The widget's own refresh interval, or null when it follows the global one. */
export function getWidgetRefreshSeconds(item: WidgetItem): number | null {
    return parseRefreshSeconds(item.metadata?.[REFRESH_SECONDS_KEY]);
}

/** Sets (or, with null, removes) the widget's own refresh interval. */
export function setWidgetRefreshSeconds(item: WidgetItem, seconds: number | null): WidgetItem {
    const { [REFRESH_SECONDS_KEY]: _previous, ...metadata } = item.metadata ?? {};
    const next = seconds === null ? metadata : { ...metadata, [REFRESH_SECONDS_KEY]: String(seconds) };
    const { metadata: _metadata, ...rest } = item;
    return Object.keys(next).length > 0 ? { ...rest, metadata: next } : rest;
}

export function getWidgetRefreshOnActivity(item: WidgetItem): boolean {
    return item.metadata?.[REFRESH_ON_ACTIVITY_KEY] === 'true';
}

/** Turns rendering again on activity on or off for the widget. */
export function setWidgetRefreshOnActivity(item: WidgetItem, enabled: boolean): WidgetItem {
    const { [REFRESH_ON_ACTIVITY_KEY]: _previous, ...metadata } = item.metadata ?? {};
    const next = enabled ? { ...metadata, [REFRESH_ON_ACTIVITY_KEY]: 'true' } : metadata;
    const { metadata: _metadata, ...rest } = item;
    return Object.keys(next).length > 0 ? { ...rest, metadata: next } : rest;
}

/** The line editor's note for a widget's own refresh settings, if it has any. */
export function getRefreshModifierText(item: WidgetItem): string | undefined {
    const seconds = getWidgetRefreshSeconds(item);
    const onActivity = getWidgetRefreshOnActivity(item);
    if (seconds === null && !onActivity) {
        return undefined;
    }
    const parts = [...(seconds === null ? [] : [`${seconds}s`]), ...(onActivity ? ['activity'] : [])];
    return `(refresh: ${parts.join(', ')})`;
}

/** The intervals widgets set for themselves, shortest first. */
export function getWidgetRefreshOverrides(settings: Pick<Settings, 'lines'>): number[] {
    return settings.lines
        .flat()
        .map(getWidgetRefreshSeconds)
        .filter((seconds): seconds is number => seconds !== null)
        .sort((a, b) => a - b);
}

/**
 * How often Claude Code must draw: the shortest of the global interval and
 * every widget's own. Null when neither is set, which leaves Claude Code's
 * interval to the user.
 */
export function getDrawIntervalSeconds(settings: Pick<Settings, 'lines' | 'refreshSeconds'>): number | null {
    const intervals = [...getWidgetRefreshOverrides(settings), ...(settings.refreshSeconds ? [settings.refreshSeconds] : [])];
    return intervals.length > 0 ? Math.min(...intervals) : null;
}

/**
 * How many times a widget has rendered after this many preview draws, each
 * drawSeconds apart: as often as its own interval, or the global one, allows.
 */
export function getPreviewWidgetTicks(draws: number, drawSeconds: number | undefined, item: WidgetItem, settings: Pick<Settings, 'refreshSeconds'>): number {
    if (!drawSeconds) {
        return draws;
    }
    const seconds = getWidgetRefreshSeconds(item) ?? settings.refreshSeconds ?? drawSeconds;
    return seconds <= drawSeconds ? draws : Math.floor(draws * drawSeconds / seconds);
}

interface CachedOutput {
    key: string;
    content: string;
    renderedAt: number;
    // The transcript's state it was rendered at, for widgets that refresh on activity
    activity?: string | null;
}

interface SessionWidgetOutputs {
    version: number;
    widgets: Record<string, CachedOutput>;
}

export interface WidgetOutputs {
    /** The widget's last output while its interval runs, else null: render it. */
    reuse(item: WidgetItem, renderedFor: WidgetItem, terminalWidth: number | null | undefined): string | null;
    /** The widget's last output for these settings and width, however old, else null. */
    last(item: WidgetItem, renderedFor: WidgetItem, terminalWidth: number | null | undefined): string | null;
    remember(item: WidgetItem, renderedFor: WidgetItem, terminalWidth: number | null | undefined, content: string): void;
    /** Writes what changed; widgets no longer in the settings are dropped. */
    save(): void;
}

export function getWidgetOutputCacheDir(): string {
    return getSessionCacheDir('widget-output');
}

// What the output depends on besides time: the widget's settings, as rendered,
// and the width it was laid out for
function outputKey(renderedFor: WidgetItem, terminalWidth: number | null | undefined): string {
    return createHash('sha1').update(JSON.stringify(renderedFor)).update(`\0${terminalWidth ?? ''}`).digest('hex');
}

export interface WidgetOutputsOptions {
    sessionId: string | undefined;
    settings: Pick<Settings, 'lines' | 'refreshSeconds'>;
    now: number;
    // The session's transcript, whose size and mtime say whether it has moved on
    transcriptPath?: string | null;
    cacheDir?: string;
    // Widgets whose last output is kept even without a refresh interval, for
    // last(): the render server's slow widgets, shown when time is short
    keepLast?: (item: WidgetItem) => boolean;
}

// Changes whenever the session does: each message appends to the transcript
function transcriptActivity(transcriptPath: string | null | undefined): string | null {
    if (!transcriptPath) {
        return null;
    }
    try {
        const stat = fs.statSync(transcriptPath);
        return `${stat.size}:${stat.mtimeMs}`;
    } catch {
        return null;
    }
}

/**
 * The session's widget outputs, when any widget renders less often than every
 * draw or keepLast keeps one; null otherwise (and without a session), so every
 * widget renders.
 */
export function loadWidgetOutputs({ sessionId, settings, now, transcriptPath, cacheDir, keepLast }: WidgetOutputsOptions): WidgetOutputs | null {
    if (!sessionId || (getDrawIntervalSeconds(settings) === null && !(keepLast && settings.lines.flat().some(keepLast)))) {
        return null;
    }
    const dir = cacheDir ?? getWidgetOutputCacheDir();
    const stored = readSessionCache(dir, sessionId) as Partial<SessionWidgetOutputs> | null;
    const widgets: Record<string, CachedOutput> = stored?.version === CACHE_VERSION && typeof stored.widgets === 'object'
        ? { ...stored.widgets }
        : {};
    let changed = false;
    // Read only when a widget asks for it
    const activity = settings.lines.flat().some(getWidgetRefreshOnActivity) ? transcriptActivity(transcriptPath) : null;

    const intervalMs = (item: WidgetItem): number => (getWidgetRefreshSeconds(item) ?? settings.refreshSeconds ?? 0) * 1000;

    return {
        reuse(item, renderedFor, terminalWidth) {
            const interval = intervalMs(item);
            const cached = widgets[item.id];
            if (interval === 0 || cached?.key !== outputKey(renderedFor, terminalWidth)) {
                return null;
            }
            if (getWidgetRefreshOnActivity(item) && activity !== null && cached.activity !== activity) {
                return null;
            }
            const age = now - cached.renderedAt;
            return age >= 0 && age < interval - DUE_SLACK_MS ? cached.content : null;
        },
        last(item, renderedFor, terminalWidth) {
            const cached = widgets[item.id];
            return cached?.key === outputKey(renderedFor, terminalWidth) ? cached.content : null;
        },
        remember(item, renderedFor, terminalWidth, content) {
            const key = outputKey(renderedFor, terminalWidth);
            if (intervalMs(item) === 0) {
                // Kept for last() only: written when the output changes, not on every draw
                const cached = widgets[item.id];
                if (keepLast?.(item) && (cached?.key !== key || cached.content !== content)) {
                    widgets[item.id] = { key, content, renderedAt: now, activity };
                    changed = true;
                }
                return;
            }
            widgets[item.id] = { key, content, renderedAt: now, activity };
            changed = true;
        },
        save() {
            const ids = new Set(settings.lines.flat().map(item => item.id));
            for (const id of Object.keys(widgets)) {
                if (!ids.has(id)) {
                    Reflect.deleteProperty(widgets, id);
                    changed = true;
                }
            }
            if (changed) {
                writeSessionCache(dir, sessionId, { version: CACHE_VERSION, widgets }, now);
                changed = false;
            }
        }
    };
}
