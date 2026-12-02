import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import type { WidgetItem } from '../types/Widget';

import {
    getVisibleWidth,
    truncateStyledText,
    truncateStyledTextStart
} from './ansi';
import type { PreRenderedWidget } from './renderer';
import { getWidget } from './widgets';

// Widgets that change width between renders (a cost gaining a digit, a widget
// with nothing to show) shift everything after them along the line. A widget
// can be cut to a maximum width, padded to a minimum, or padded to the widest
// it has been lately (sticky); a padded widget with nothing to show keeps its
// space as blanks.

const STICKY_CACHE_VERSION = 1;
const STICKY_MAX_SESSIONS = 50;

interface StickyEntry {
    width: number;
    // When the widget last rendered at that width
    at: number;
}

interface StickySession {
    updatedAt: number;
    widgets: Record<string, StickyEntry>;
}

interface StickyCache {
    version: number;
    sessions: Record<string, StickySession>;
}

export interface WidgetWidthOptions {
    // Sticky widths are kept per session; without one (the TUI preview) they
    // are not applied
    sessionId?: string;
    holdMs: number;
    now?: number;
    cachePath?: string;
}

export function getStickyWidthCachePath(): string {
    return path.join(os.homedir(), '.cache', 'ccstatusline', 'sticky-widths.json');
}

function readCache(cachePath: string): StickyCache {
    try {
        const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as { version?: unknown; sessions?: unknown } | null;
        if (parsed?.version === STICKY_CACHE_VERSION && typeof parsed.sessions === 'object' && parsed.sessions !== null) {
            return { version: STICKY_CACHE_VERSION, sessions: parsed.sessions as Record<string, StickySession> };
        }
    } catch {
        // A missing or torn file is an empty cache
    }
    return { version: STICKY_CACHE_VERSION, sessions: {} };
}

function writeCache(cachePath: string, cache: StickyCache): void {
    const tempPath = `${cachePath}.${process.pid}.tmp`;
    try {
        fs.mkdirSync(path.dirname(cachePath), { recursive: true });
        fs.writeFileSync(tempPath, JSON.stringify(cache), 'utf8');
        fs.renameSync(tempPath, cachePath);
    } catch {
        // Best effort: rendering never fails over the cache
        try {
            fs.unlinkSync(tempPath);
        } catch { /* nothing to clean up */ }
    }
}

function pruneSessions(cache: StickyCache): void {
    const ids = Object.keys(cache.sessions);
    if (ids.length <= STICKY_MAX_SESSIONS) {
        return;
    }

    const oldest = ids.sort((a, b) => (cache.sessions[a]?.updatedAt ?? 0) - (cache.sessions[b]?.updatedAt ?? 0));
    for (const stale of oldest.slice(0, ids.length - STICKY_MAX_SESSIONS)) {
        Reflect.deleteProperty(cache.sessions, stale);
    }
}

/**
 * The width a sticky widget pads to now: its widest since that width was last
 * reached, until that is older than the hold, then its current width.
 */
export function nextStickyEntry(previous: StickyEntry | undefined, width: number, now: number, holdMs: number): StickyEntry {
    if (!previous || width >= previous.width || now - previous.at > holdMs) {
        return { width, at: now };
    }
    return previous;
}

export function cutToMaxWidth(item: WidgetItem, content: string): string {
    const maxWidth = item.maxWidth;
    if (!maxWidth || maxWidth <= 0 || getWidget(item.type)?.handlesMaxWidth?.()) {
        return content;
    }

    switch (item.ellipsis ?? 'end') {
        case 'start':
            return truncateStyledTextStart(content, maxWidth);
        case 'none':
            return truncateStyledText(content, maxWidth, { ellipsis: false });
        case 'end':
            return truncateStyledText(content, maxWidth, { ellipsis: true });
    }
}

export function padToWidth(item: WidgetItem, content: string, width: number): string {
    const missing = width - getVisibleWidth(content);
    if (missing <= 0) {
        return content;
    }

    const blanks = ' '.repeat(missing);
    return item.widthAlign === 'right' ? blanks + content : content + blanks;
}

function usesWidthOptions(item: WidgetItem): boolean {
    return Boolean(item.maxWidth) || Boolean(item.minWidth) || item.stickyWidth === true;
}

/**
 * Applies each widget's width options to its pre-rendered text, in place:
 * cut to maxWidth, then pad to its minimum or sticky width. Separators are
 * left alone.
 */
export function applyWidgetWidths(lines: PreRenderedWidget[][], options: WidgetWidthOptions): void {
    const now = options.now ?? Date.now();
    const sessionId = options.sessionId;
    const cachePath = options.cachePath ?? getStickyWidthCachePath();
    const hasSticky = sessionId !== undefined
        && lines.some(line => line.some(entry => entry.widget.stickyWidth === true));
    const cache = hasSticky ? readCache(cachePath) : null;
    const session: StickySession | null = cache && sessionId !== undefined
        ? (cache.sessions[sessionId] ?? { updatedAt: now, widgets: {} })
        : null;
    let changed = false;

    for (const line of lines) {
        for (const entry of line) {
            const item = entry.widget;
            if (item.type === 'separator' || item.type === 'flex-separator' || !usesWidthOptions(item)) {
                continue;
            }

            let content = cutToMaxWidth(item, entry.content);
            let target = item.minWidth ?? 0;

            if (item.stickyWidth && session) {
                const previous = session.widgets[item.id];
                const next = nextStickyEntry(previous, getVisibleWidth(content), now, options.holdMs);
                if (next !== previous) {
                    session.widgets[item.id] = next;
                    changed = true;
                }
                target = Math.max(target, next.width);
            }

            // A cap below the minimum wins: the widget is never wider than it
            if (item.maxWidth && item.maxWidth > 0) {
                target = Math.min(target, item.maxWidth);
            }

            content = padToWidth(item, content, target);
            entry.content = content;
            entry.plainLength = getVisibleWidth(content);
        }
    }

    if (cache && session && sessionId !== undefined && changed) {
        session.updatedAt = now;
        cache.sessions[sessionId] = session;
        pruneSessions(cache);
        writeCache(cachePath, cache);
    }
}
