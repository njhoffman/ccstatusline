import chalk from 'chalk';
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
import {
    WidgetItemSchema,
    type WidgetItem
} from '../../types/Widget';
import { stripSgrCodes } from '../ansi';
import { updateColorMap } from '../colors';
import {
    applyMergeTargetHiding,
    calculateMaxWidthsFromPreRendered,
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

describe('maxWidth in settings', () => {
    it('reads a fraction or a negative as the nearest whole width', () => {
        expect(WidgetItemSchema.parse({ id: '1', type: 'custom-text', maxWidth: 7.6 }).maxWidth).toBe(7);
        expect(WidgetItemSchema.parse({ id: '1', type: 'custom-text', maxWidth: -3 }).maxWidth).toBe(0);
        expect(WidgetItemSchema.parse({ id: '1', type: 'custom-text' }).maxWidth).toBeUndefined();
    });
});

describe('padToWidth', () => {
    it('pads on the side the alignment leaves', () => {
        expect(padToWidth({ id: 'a', type: 'x' }, '$9.87', 6)).toBe('$9.87 ');
        expect(padToWidth({ id: 'a', type: 'x', widthAlign: 'right' }, '$9.87', 6)).toBe(' $9.87');
        expect(padToWidth({ id: 'a', type: 'x' }, '$10.02', 4)).toBe('$10.02');
    });

    it('splits the padding between both sides when centered', () => {
        const centered = { id: 'a', type: 'x', widthAlign: 'center' as const };
        expect(padToWidth(centered, 'ab', 6)).toBe('  ab  ');
        expect(padToWidth(centered, 'ab', 5)).toBe(' ab  ');
        expect(padToWidth(centered, 'ab', 3)).toBe('ab ');
        expect(padToWidth(centered, 'abc', 2)).toBe('abc');
    });

    it('measures styled text by its visible width when centering', () => {
        const centered = { id: 'a', type: 'x', widthAlign: 'center' as const };
        expect(padToWidth(centered, '\x1b[31mab\x1b[39m', 6)).toBe('  \x1b[31mab\x1b[39m  ');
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

    it('pads a cut that lands short on a wide character back to the maximum width', () => {
        const lines = [[entry('a日本語日本語', { maxWidth: 8, ellipsis: 'start' })], [entry('日本語日本語abc', { maxWidth: 8 })]];
        apply(lines, 0);
        expect(lines.map(line => line[0]?.plainLength)).toEqual([8, 8]);
        expect(lines[0]?.[0]?.content).toBe('...本語 ');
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

    it('keeps a merged icon\'s columns as blanks while its sized target keeps its space', () => {
        const icon = (): PreRenderedWidget => ({ content: '⎇ ', plainLength: 2, widget: { id: 'icon', type: 'custom-symbol', merge: 'no-padding', metadata: { hide: 'merge-target-hidden' } } });
        const sized = [icon(), entry('', { id: 'b', type: 'git-branch', minWidth: 6 })];
        const unsized = [icon(), entry('', { id: 'b', type: 'git-branch' })];
        applyMergeTargetHiding(sized);
        applyMergeTargetHiding(unsized);
        apply([sized, unsized], 0);

        expect(sized.map(item => item.content)).toEqual(['  ', '      ']);
        expect(sized[0]?.plainLength).toBe(2);
        // Without a width of its own the target takes no space, and neither does the icon
        expect(unsized.map(item => item.content)).toEqual(['', '']);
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

describe('width options with Powerline, auto-align, merges and flex separators', () => {
    const base = { ...DEFAULT_SETTINGS, defaultPadding: ' ' };
    const powerline = { ...base, powerline: { ...DEFAULT_SETTINGS.powerline, enabled: true } };
    const autoAlign = { ...powerline, powerline: { ...powerline.powerline, autoAlign: true } };
    const originalChalkLevel = chalk.level;
    let dir: string;

    // Colors on, as the real entry point sets them, so segments have backgrounds
    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-width-render-'));
        chalk.level = 2;
        updateColorMap();
    });

    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
        chalk.level = originalChalkLevel;
        updateColorMap();
    });

    function renderLines(lines: WidgetItem[][], settings: typeof base, options: { sessionId?: string; now?: number } = {}): string[] {
        const context = { isPreview: false, terminalWidth: 120 };
        const preRendered = preRenderAllWidgets(lines, settings, context);
        applyWidgetWidths(preRendered, { holdMs: 300_000, cacheDir: dir, ...options });
        const maxWidths = calculateMaxWidthsFromPreRendered(preRendered, settings);
        return lines.map((line, index) => renderStatusLine(line, settings, context, preRendered[index] ?? [], maxWidths));
    }

    const text = (id: string, customText: string, extra: Partial<WidgetItem> = {}): WidgetItem => ({ id, type: 'custom-text', customText, color: 'white', backgroundColor: 'bgBlue', ...extra });

    it('keeps an empty padded widget\'s Powerline segment, background and separators', () => {
        const [shown] = renderLines([[text('1', 'abc', { minWidth: 6 }), text('2', 'next', { backgroundColor: 'bgRed' })]], powerline);
        const [empty] = renderLines([[text('1', '', { minWidth: 6 }), text('2', 'next', { backgroundColor: 'bgRed' })]], powerline);
        const plainShown = stripSgrCodes(shown ?? '');
        const plainEmpty = stripSgrCodes(empty ?? '');

        expect(plainEmpty.indexOf('next')).toBe(plainShown.indexOf('next'));
        expect(plainEmpty.split('\uE0B0').length).toBe(plainShown.split('\uE0B0').length);
        // The blank segment is still drawn on its background
        expect(stripSgrCodes(empty ?? '').startsWith(' '.repeat(8))).toBe(true);
        expect(empty).toMatch(/\x1b\[48;5;26m {8}/);
    });

    it('aligns auto-align columns by the padded widths', () => {
        const [first, second] = renderLines([
            [text('a1', 'ab', { minWidth: 9 }), text('a2', 'X')],
            [text('b1', 'abcd'), text('b2', 'Y')]
        ], autoAlign);

        const columnOf = (line: string | undefined, mark: string) => stripSgrCodes(line ?? '').indexOf(mark);
        expect(columnOf(first, 'X')).toBe(columnOf(second, 'Y'));
        expect(columnOf(first, 'X')).toBeGreaterThanOrEqual(9);
    });

    it('leaves a widget excluded from auto-align out of the column widths', () => {
        const [first, second] = renderLines([
            [text('a1', 'ab', { minWidth: 9, excludeFromAutoAlign: true }), text('a2', 'X')],
            [text('b1', 'abcd'), text('b2', 'Y')]
        ], autoAlign);

        const plainFirst = stripSgrCodes(first ?? '');
        const plainSecond = stripSgrCodes(second ?? '');
        // The excluded widget keeps its own padded width, without widening the other line's column
        expect(plainFirst).toContain('ab       ');
        expect(plainSecond.indexOf('Y')).toBeLessThan(9);
    });

    it('pads the head of a no-padding merge, keeping its partner joined after the blanks', () => {
        const [line] = renderLines([[
            { id: '1', type: 'custom-text', customText: 'ab', minWidth: 5, merge: 'no-padding' },
            { id: '2', type: 'custom-text', customText: 'cd' }
        ]], { ...base, defaultSeparator: '|' });

        expect(stripSgrCodes(line ?? '')).toContain('ab   cd');
    });

    it('keeps a flex-separated right side fixed while a sticky widget before it shrinks', () => {
        const widgets = (cost: string): WidgetItem[] => [
            { id: 'cost', type: 'custom-text', customText: cost, stickyWidth: true },
            { id: 'f', type: 'flex-separator' },
            { id: 'end', type: 'custom-text', customText: 'END' }
        ];
        const [wide] = renderLines([widgets('$10.02')], base, { sessionId: 's', now: 1000 });
        const [narrow] = renderLines([widgets('$9.8')], base, { sessionId: 's', now: 2000 });
        const plainWide = stripSgrCodes(wide ?? '');
        const plainNarrow = stripSgrCodes(narrow ?? '');

        expect(plainNarrow.length).toBe(plainWide.length);
        expect(plainNarrow.indexOf('END')).toBe(plainWide.indexOf('END'));
        expect(plainNarrow.startsWith(' $9.8  ')).toBe(true);
    });
});
