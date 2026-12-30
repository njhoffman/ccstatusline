import chalk from 'chalk';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it
} from 'vitest';

import type { RenderContext } from '../../types/RenderContext';
import {
    DEFAULT_SETTINGS,
    type Settings
} from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import { getVisibleWidth } from '../ansi';
import { updateColorMap } from '../colors';
import {
    calculateMaxWidthsFromPreRendered,
    preRenderAllWidgets,
    renderStatusLine
} from '../renderer';

const RESET = '\x1b[0m';

function renderLine(widgets: WidgetItem[], terminalWidth: number, overrides: Partial<Settings> = {}): string {
    const settings: Settings = { ...DEFAULT_SETTINGS, colorLevel: 3, ...overrides };
    const context: RenderContext = { isPreview: false, terminalWidth };
    const preRenderedLines = preRenderAllWidgets([widgets], settings, context);
    const maxWidths = calculateMaxWidthsFromPreRendered(preRenderedLines, settings);
    return renderStatusLine(widgets, settings, context, preRenderedLines[0] ?? [], maxWidths);
}

// The escapes after the last visible character: what the terminal is left with
function trailingEscapes(line: string): string {
    const match = /(?:\x1b\[[0-9;]*m)*$/.exec(line);
    return match?.[0] ?? '';
}

describe('a line cut to the terminal width', () => {
    const originalLevel = chalk.level;
    const long: WidgetItem[] = [{
        id: 'a',
        type: 'custom-text',
        customText: 'hello world this is a long line of text',
        color: 'white',
        backgroundColor: 'bgRed'
    }];

    beforeEach(() => {
        chalk.level = 3;
        updateColorMap();
    });

    afterEach(() => {
        chalk.level = originalLevel;
        updateColorMap();
    });

    it('ends with a reset in standard mode', () => {
        const line = renderLine(long, 30);

        expect(getVisibleWidth(line)).toBeLessThanOrEqual(30);
        expect(line).toContain('...');
        expect(trailingEscapes(line).endsWith(RESET)).toBe(true);
    });

    it('ends with a reset in Powerline mode', () => {
        const line = renderLine(long, 30, { powerline: { ...DEFAULT_SETTINGS.powerline, enabled: true } });

        expect(getVisibleWidth(line)).toBeLessThanOrEqual(30);
        expect(line).toContain('...');
        expect(trailingEscapes(line).endsWith(RESET)).toBe(true);
    });

    it('adds nothing to a line without colors', () => {
        chalk.level = 0;
        updateColorMap();
        const line = renderLine(long, 30, { colorLevel: 0 });

        expect(line).not.toContain('\x1b[');
    });
});
