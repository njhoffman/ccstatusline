import type { WidgetItem } from '../types/Widget';

import {
    getVisibleWidth,
    truncateStyledText,
    truncateStyledTextStart
} from './ansi';
import type { PreRenderedWidget } from './renderer';
import {
    getSessionCacheDir,
    readSessionCache,
    writeSessionCache
} from './session-cache';
import { getWidget } from './widgets';

// Widgets that change width between renders (a cost gaining a digit, a widget
// with nothing to show) shift everything after them along the line. A widget
// can be cut to a maximum width, padded to a minimum, or padded to the widest
// it has been lately (sticky); a padded widget with nothing to show keeps its
// space as blanks.

const STICKY_CACHE_VERSION = 2;

interface StickyEntry {
    width: number;
    // When the widget last rendered at that width
    at: number;
}

interface StickySession {
    version: number;
    widgets: Record<string, StickyEntry>;
}

export interface WidgetWidthOptions {
    // Sticky widths are kept per session; without one (the TUI preview) they
    // are not applied
    sessionId?: string;
    holdMs: number;
    now?: number;
    cacheDir?: string;
}

export function getStickyWidthCacheDir(): string {
    return getSessionCacheDir('sticky-widths');
}

function readStickySession(dir: string, sessionId: string): StickySession {
    const value = readSessionCache(dir, sessionId) as { version?: unknown; widgets?: unknown } | null;
    if (value?.version === STICKY_CACHE_VERSION && typeof value.widgets === 'object' && value.widgets !== null) {
        return { version: STICKY_CACHE_VERSION, widgets: value.widgets as Record<string, StickyEntry> };
    }
    return { version: STICKY_CACHE_VERSION, widgets: {} };
}

/**
 * The width a sticky widget pads to now: its widest since that width was last
 * reached, until that is older than the hold, then its current width.
 */
export function nextStickyEntry(previous: StickyEntry | undefined, width: number, now: number, holdMs: number): StickyEntry {
    if (!previous || width > previous.width || now - previous.at > holdMs) {
        return { width, at: now };
    }
    // Still at its widest: the hold runs from the last time it was this wide,
    // but that time is only moved on now and then, so a steady widget doesn't
    // write its session file on every render
    if (width === previous.width && now - previous.at > holdMs / 10) {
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

    switch (item.widthAlign) {
        case 'right':
            return ' '.repeat(missing) + content;
        case 'center': {
            // An odd column goes after the text, so it leans left
            const before = Math.floor(missing / 2);
            return ' '.repeat(before) + content + ' '.repeat(missing - before);
        }
        default:
            return content + ' '.repeat(missing);
    }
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
    const cacheDir = options.cacheDir ?? getStickyWidthCacheDir();
    const hasSticky = sessionId !== undefined
        && lines.some(line => line.some(entry => entry.widget.stickyWidth === true));
    const session = hasSticky ? readStickySession(cacheDir, sessionId) : null;
    let changed = false;

    for (const line of lines) {
        for (const entry of line) {
            const item = entry.widget;
            if (item.type === 'separator' || item.type === 'flex-separator' || !usesWidthOptions(item)) {
                continue;
            }

            let content = cutToMaxWidth(item, entry.content);
            let target = item.minWidth ?? 0;
            // A cut at a wide character can land a column short; pad it back,
            // so a cut widget is always exactly its maximum width
            if (content !== entry.content && item.maxWidth) {
                target = Math.max(target, item.maxWidth);
            }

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

    // A decorative item hidden with its empty merge target keeps its columns
    // as blanks when the target kept its space, so the line still doesn't shift
    for (const line of lines) {
        for (const entry of line) {
            const hidden = entry.mergeHidden;
            if (hidden && hidden.target.content !== '' && entry.content === '') {
                entry.content = ' '.repeat(hidden.width);
                entry.plainLength = hidden.width;
            }
        }
    }

    if (session && sessionId !== undefined && changed) {
        writeSessionCache(cacheDir, sessionId, session, now);
    }
}
