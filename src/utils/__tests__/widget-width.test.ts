import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it
} from 'vitest';

import { DEFAULT_SETTINGS } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import { stripSgrCodes } from '../ansi';
import {
    preRenderAllWidgets,
    renderStatusLine,
    type PreRenderedWidget
} from '../renderer';
import {
    applyWidgetWidths,
    cutToMaxWidth,
    nextStickyEntry,
    padToWidth
} from '../widget-width';

function entry(content: string, widget: Partial<WidgetItem> = {}): PreRenderedWidget {
    return { content, plainLength: content.length, widget: { id: 'w', type: 'custom-text', ...widget } };
}

describe('cutToMaxWidth', () => {
    it('cuts at the end with an ellipsis by default', () => {
        expect(cutToMaxWidth({ id: 'a', type: 'custom-text', maxWidth: 8 }, 'feature/long-name')).toBe('featu...');
    });

    it('cuts at the start, or without a marker', () => {
        expect(cutToMaxWidth({ id: 'a', type: 'custom-text', maxWidth: 8, ellipsis: 'start' }, 'feature/long-name')).toBe('...-name');
        expect(cutToMaxWidth({ id: 'a', type: 'custom-text', maxWidth: 8, ellipsis: 'none' }, 'feature/long-name')).toBe('feature/');
    });

    it('keeps the colors in force at a start cut', () => {
        const cut = cutToMaxWidth({ id: 'a', type: 'custom-text', maxWidth: 6, ellipsis: 'start' }, '\x1b[31mabcdefgh\x1b[39m');
        expect(cut).toBe('\x1b[31m...fgh\x1b[39m');
    });

    it('leaves widgets that cut themselves alone', () => {
        expect(cutToMaxWidth({ id: 'a', type: 'git-branch', maxWidth: 4 }, '⎇ feature')).toBe('⎇ feature');
    });
});

describe('padToWidth', () => {
    it('pads on the side the alignment leaves', () => {
        expect(padToWidth({ id: 'a', type: 'x' }, '$9.87', 6)).toBe('$9.87 ');
        expect(padToWidth({ id: 'a', type: 'x', widthAlign: 'right' }, '$9.87', 6)).toBe(' $9.87');
        expect(padToWidth({ id: 'a', type: 'x' }, '$10.02', 4)).toBe('$10.02');
    });
});

describe('nextStickyEntry', () => {
    it('keeps the widest width until it is older than the hold', () => {
        const wide = nextStickyEntry(undefined, 6, 1000, 300_000);
        expect(wide).toEqual({ width: 6, at: 1000 });
        expect(nextStickyEntry(wide, 4, 200_000, 300_000)).toBe(wide);
        // At its widest again: the time moves on only once a tenth of the hold has passed
        expect(nextStickyEntry(wide, 6, 20_000, 300_000)).toBe(wide);
        expect(nextStickyEntry(wide, 6, 200_000, 300_000)).toEqual({ width: 6, at: 200_000 });
        expect(nextStickyEntry(wide, 8, 2000, 300_000)).toEqual({ width: 8, at: 2000 });
        expect(nextStickyEntry(wide, 4, 301_001, 300_000)).toEqual({ width: 4, at: 301_001 });
    });
});

describe('applyWidgetWidths', () => {
    let dir: string;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-widths-'));
    });

    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });

    function apply(lines: PreRenderedWidget[][], now: number, sessionId: string | null = 's1') {
        applyWidgetWidths(lines, { sessionId: sessionId ?? undefined, holdMs: 300_000, now, cacheDir: dir });
        return lines.map(line => line.map(item => item.content));
    }

    it('pads to the minimum width, and fills an empty widget with blanks', () => {
        expect(apply([[entry('$9.87', { minWidth: 7 }), entry('', { minWidth: 3 }), entry('', {})]], 0)).toEqual([['$9.87  ', '   ', '']]);
    });

    it('never pads past the maximum width', () => {
        expect(apply([[entry('ab', { minWidth: 10, maxWidth: 4 })]], 0)).toEqual([['ab  ']]);
    });

    it('holds a sticky widget at its widest, blank while it shows nothing, then lets it shrink', () => {
        const sticky = { id: 'cost', stickyWidth: true, widthAlign: 'right' as const };
        expect(apply([[entry('$10.02', sticky)]], 0)).toEqual([['$10.02']]);
        expect(apply([[entry('$9.87', sticky)]], 60_000)).toEqual([[' $9.87']]);
        expect(apply([[entry('', sticky)]], 120_000)).toEqual([['      ']]);
        expect(apply([[entry('$9.87', sticky)]], 400_000)).toEqual([['$9.87']]);
    });

    it('keeps sessions and widgets apart, and ignores sticky without a session', () => {
        apply([[entry('wide-value', { id: 'a', stickyWidth: true })]], 0, 's1');
        expect(apply([[entry('x', { id: 'a', stickyWidth: true })]], 1, 's2')).toEqual([['x']]);
        expect(apply([[entry('x', { id: 'b', stickyWidth: true })]], 1, 's1')).toEqual([['x']]);
        expect(apply([[entry('x', { id: 'a', stickyWidth: true })]], 1, null)).toEqual([['x']]);
        expect(apply([[entry('x', { id: 'a', stickyWidth: true })]], 1, 's1')).toEqual([['x         ']]);
    });

    it('keeps each session in its own file, written only when a width changes', () => {
        const sticky = { id: 'cost', stickyWidth: true };
        apply([[entry('$10.02', sticky)]], 0, 'a');
        apply([[entry('x', sticky)]], 0, 'b');
        expect(fs.readdirSync(dir).sort()).toEqual(['a.json', 'b.json']);

        const file = path.join(dir, 'a.json');
        const written = fs.statSync(file).mtimeMs;
        fs.utimesSync(file, 1, 1);
        apply([[entry('$9.87', sticky)]], 1000, 'a');
        apply([[entry('$10.02', sticky)]], 2000, 'a');
        expect(fs.statSync(file).mtimeMs).toBe(1000);
        expect(written).toBeGreaterThan(1000);
    });

    it('updates the measured width the renderer aligns by', () => {
        const lines = [[entry('ab', { minWidth: 5 })]];
        apply(lines, 0);
        expect(lines[0]?.[0]?.plainLength).toBe(5);
    });
});

describe('width options in a rendered line', () => {
    const settings = { ...DEFAULT_SETTINGS, defaultPadding: ' ', defaultSeparator: '|' };

    function render(widgets: WidgetItem[]): string {
        const preRendered = preRenderAllWidgets([widgets], settings, { isPreview: false, terminalWidth: 200 });
        applyWidgetWidths(preRendered, { holdMs: 0 });
        return stripSgrCodes(renderStatusLine(widgets, settings, { isPreview: false, terminalWidth: 200 }, preRendered[0] ?? [], []));
    }

    it('keeps the space and separators of an empty sized widget, so what follows stays put', () => {
        const shown = render([
            { id: '1', type: 'custom-text', customText: 'abc', minWidth: 5 },
            { id: '2', type: 'custom-text', customText: 'next' }
        ]);
        const empty = render([
            { id: '1', type: 'custom-text', customText: '', minWidth: 5 },
            { id: '2', type: 'custom-text', customText: 'next' }
        ]);

        expect(shown.indexOf('next')).toBe(empty.indexOf('next'));
        expect(shown.indexOf('next')).toBeGreaterThan(0);
    });
});
