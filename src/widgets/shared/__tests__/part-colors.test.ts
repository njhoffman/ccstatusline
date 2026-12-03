import chalk from 'chalk';
import {
    afterAll,
    beforeAll,
    describe,
    expect,
    it
} from 'vitest';

import type { WidgetItem } from '../../../types/Widget';
import { getColorAnsiCode } from '../../../utils/colors';
import {
    getPartColor,
    getPartColorCode,
    isPartColorsEnabled,
    makePartPainter,
    resetPartColors,
    setPartColor,
    setPartColorsEnabled,
    type ColorPart
} from '../part-colors';

const PASSED: ColorPart = { key: 'passed', label: 'passed', defaultColor: 'green' };
const COUNT: ColorPart = { key: 'count', label: 'count', defaultColor: null };
const ITEM: WidgetItem = { id: '1', type: 'test-progress' };
const OPTIONS = { colorLevel: 'ansi256' as const, colorsDisabled: false };

const originalChalkLevel = chalk.level;
beforeAll(() => {
    chalk.level = 2;
});
afterAll(() => {
    chalk.level = originalChalkLevel;
});

describe('part colors', () => {
    it('defaults each part, and stores only what differs from the default', () => {
        expect(getPartColor(ITEM, PASSED)).toBe('green');
        expect(getPartColor(ITEM, COUNT)).toBeNull();

        const yellow = setPartColor(ITEM, PASSED, 'yellow');
        expect(yellow.metadata).toEqual({ 'color.passed': 'yellow' });
        expect(setPartColor(yellow, PASSED, 'green').metadata).toBeUndefined();
    });

    it('stores the widget color for a part whose default is a color', () => {
        const widget = setPartColor(ITEM, PASSED, null);
        expect(widget.metadata).toEqual({ 'color.passed': 'widget' });
        expect(getPartColor(widget, PASSED)).toBeNull();
        expect(setPartColor(ITEM, COUNT, null).metadata).toBeUndefined();
    });

    it('is on until turned off, and resets to the defaults', () => {
        expect(isPartColorsEnabled(ITEM)).toBe(true);
        const off = setPartColorsEnabled(setPartColor(ITEM, COUNT, 'blue'), false);
        expect(isPartColorsEnabled(off)).toBe(false);
        expect(setPartColorsEnabled(off, true).metadata).toEqual({ 'color.count': 'blue' });
        expect(resetPartColors(off, [PASSED, COUNT]).metadata).toBeUndefined();
    });

    it('paints a part in its color, ending with the default foreground', () => {
        const paint = makePartPainter(ITEM, OPTIONS);
        expect(paint('✓', PASSED)).toBe(`${getColorAnsiCode('green', 'ansi256')}✓\x1b[39m`);
        expect(paint('12', COUNT)).toBe('12');
        expect(paint('', PASSED)).toBe('');
    });

    it('paints nothing with part colors off or at No Color', () => {
        expect(makePartPainter(setPartColorsEnabled(ITEM, false), OPTIONS)('✓', PASSED)).toBe('✓');
        expect(makePartPainter(ITEM, { ...OPTIONS, colorsDisabled: true })('✓', PASSED)).toBe('✓');
        expect(getPartColorCode(ITEM, PASSED, { ...OPTIONS, colorsDisabled: true })).toBe('');
        expect(getPartColorCode(ITEM, COUNT, OPTIONS)).toBe('');
        expect(getPartColorCode(ITEM, PASSED, OPTIONS)).toBe(getColorAnsiCode('green', 'ansi256'));
    });
});
