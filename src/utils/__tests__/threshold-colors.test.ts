import chalk from 'chalk';
import {
    afterAll,
    afterEach,
    beforeAll,
    describe,
    expect,
    it,
    vi
} from 'vitest';

import type { RenderContext } from '../../types/RenderContext';
import {
    DEFAULT_SETTINGS,
    type Settings
} from '../../types/Settings';
import type {
    Widget,
    WidgetItem
} from '../../types/Widget';
import {
    getColorAnsiCode,
    getColorRgb,
    getNamedColorNames,
    updateColorMap
} from '../colors';
import {
    calculateMaxWidthsFromPreRendered,
    preRenderAllWidgets,
    renderStatusLine
} from '../renderer';
import {
    HIT_RATE_PRESET,
    applyItemThreshold,
    applyThresholdColors,
    formatThresholds,
    getPercentPreset,
    getThresholdModifierText,
    isThresholdColored,
    parseThresholds,
    resolveThresholdColor,
    setItemThresholds,
    supportsThresholds
} from '../threshold-colors';
import * as widgets from '../widgets';

const STOPS = [
    { value: 0, color: 'hex:00ff00' },
    { value: 50, color: 'hex:ffff00' },
    { value: 80, color: 'hex:ff0000' }
];
const SPEC = '0:hex:00ff00,50:hex:ffff00,80:hex:ff0000';
const CONTEXT: RenderContext = { isPreview: true };

function makeSettings(overrides: Partial<Settings> = {}): Settings {
    return {
        ...DEFAULT_SETTINGS,
        colorLevel: 3,
        ...overrides,
        powerline: { ...DEFAULT_SETTINGS.powerline, ...(overrides.powerline ?? {}) }
    };
}

// A numeric widget showing `value`, opted into thresholds
function fakeWidget(value: number | null, preset = true): Widget {
    return {
        getDefaultColor: () => 'white',
        getDescription: () => 'fake',
        getDisplayName: () => 'Fake',
        getCategory: () => 'Test',
        getEditorDisplay: () => ({ displayText: 'Fake' }),
        render: () => `n=${value ?? '-'}`,
        supportsRawValue: () => false,
        supportsColors: () => true,
        getNumericValue: () => value,
        ...(preset ? { getThresholdPreset: () => [] } : {})
    };
}

function stubWidget(widget: Widget) {
    return vi.spyOn(widgets, 'getWidget').mockImplementation(() => widget);
}

describe('parseThresholds and formatThresholds', () => {
    it('reads value:color pairs sorted by value, colors with colons included', () => {
        expect(parseThresholds('80:red, 0:green,50:ansi256:178')).toEqual([
            { value: 0, color: 'green' },
            { value: 50, color: 'ansi256:178' },
            { value: 80, color: 'red' }
        ]);
        expect(parseThresholds('-5.5:blue')).toEqual([{ value: -5.5, color: 'blue' }]);
    });

    it('skips bad entries and reads nothing from no spec', () => {
        expect(parseThresholds('x:red,10:,20:green,30')).toEqual([{ value: 20, color: 'green' }]);
        expect(parseThresholds(undefined)).toEqual([]);
        expect(parseThresholds('')).toEqual([]);
    });

    it('round-trips', () => {
        expect(formatThresholds(parseThresholds(SPEC))).toBe(SPEC);
        expect(formatThresholds([{ value: 9, color: 'red' }, { value: 1, color: 'green' }])).toBe('1:green,9:red');
    });
});

describe('resolveThresholdColor', () => {
    it('takes the last stop at or below the value, and the first below them all', () => {
        expect(resolveThresholdColor(STOPS, -10, false)).toBe('hex:00ff00');
        expect(resolveThresholdColor(STOPS, 0, false)).toBe('hex:00ff00');
        expect(resolveThresholdColor(STOPS, 49.9, false)).toBe('hex:00ff00');
        expect(resolveThresholdColor(STOPS, 50, false)).toBe('hex:ffff00');
        expect(resolveThresholdColor(STOPS, 80, false)).toBe('hex:ff0000');
        expect(resolveThresholdColor(STOPS, 1000, false)).toBe('hex:ff0000');
    });

    it('blends between neighboring stops, landing on each stop exactly', () => {
        expect(resolveThresholdColor(STOPS, 50, true)).toBe('hex:ffff00');
        expect(resolveThresholdColor(STOPS, 95, true)).toBe('hex:ff0000');
        const between = resolveThresholdColor(STOPS, 65, true);
        expect(between).toMatch(/^hex:[0-9a-f]{6}$/);
        expect(between).not.toBe('hex:ffff00');
        expect(between).not.toBe('hex:ff0000');
        // Red stays full between yellow and red; green falls off
        const rgb = getColorRgb(between ?? '');
        expect(rgb?.r).toBeGreaterThan(200);
        expect(rgb?.g).toBeGreaterThan(0);
        expect(rgb?.g).toBeLessThan(255);
    });

    it('blends named colors through their truecolor values', () => {
        expect(resolveThresholdColor([{ value: 0, color: 'green' }, { value: 10, color: 'red' }], 5, true)).toMatch(/^hex:/);
    });

    it('steps where a stop has no RGB value', () => {
        const stops = [{ value: 0, color: 'gradient:rainbow' }, { value: 10, color: 'red' }];
        expect(resolveThresholdColor(stops, 5, true)).toBe('gradient:rainbow');
    });

    it('has no color without stops or a finite value', () => {
        expect(resolveThresholdColor([], 5, false)).toBeUndefined();
        expect(resolveThresholdColor(STOPS, Number.NaN, false)).toBeUndefined();
    });
});

describe('setItemThresholds', () => {
    const item: WidgetItem = { id: '1', type: 'context-percentage', metadata: { label: 'C ' } };

    it('stores the stops sorted, with blend only when on', () => {
        expect(setItemThresholds(item, [...STOPS].reverse(), false).metadata).toEqual({ label: 'C ', thresholds: SPEC });
        expect(setItemThresholds(item, STOPS, true).metadata).toEqual({ label: 'C ', thresholds: SPEC, thresholdBlend: 'true' });
    });

    it('removes both keys, and an emptied metadata, with no stops', () => {
        const withStops = setItemThresholds({ id: '1', type: 'x' }, STOPS, true);
        expect(setItemThresholds(withStops, [], true)).toEqual({ id: '1', type: 'x' });
        expect(setItemThresholds(setItemThresholds(item, STOPS, true), [], false)).toEqual(item);
    });

    it('notes the stops in the item list', () => {
        expect(getThresholdModifierText(setItemThresholds(item, STOPS, true))).toBe('(thresholds: 0 50 80, blend)');
        expect(getThresholdModifierText(item)).toBeUndefined();
    });
});

describe('presets', () => {
    it('reverse for a remaining percentage and for a hit rate', () => {
        expect(getPercentPreset(false).map(stop => stop.color)).toEqual(['green', 'yellow', 'red']);
        expect(getPercentPreset(true).map(stop => stop.color)).toEqual(['red', 'yellow', 'green']);
        expect(HIT_RATE_PRESET.map(stop => stop.color)).toEqual(['red', 'yellow', 'green']);
    });
});

describe('named color values', () => {
    const level = chalk.level;
    beforeAll(() => {
        chalk.level = 3;
        updateColorMap();
    });
    afterAll(() => {
        chalk.level = level;
        updateColorMap();
    });

    it('match the truecolor codes COLOR_MAP draws', () => {
        for (const name of getNamedColorNames()) {
            const rgb = getColorRgb(name);
            expect(`${name} ${getColorAnsiCode(name, 'truecolor')}`).toBe(`${name} \x1b[38;2;${rgb?.r};${rgb?.g};${rgb?.b}m`);
        }
    });

    it('reads hex and ansi256 colors, and nothing else', () => {
        expect(getColorRgb('hex:102030')).toEqual({ r: 16, g: 32, b: 48 });
        expect(getColorRgb('ansi256:196')).toEqual({ r: 255, g: 0, b: 0 });
        expect(getColorRgb('ansi256:1')).toEqual(getColorRgb('red'));
        expect(getColorRgb('ansi256:300')).toBeNull();
        expect(getColorRgb('bgRed')).toBeNull();
        expect(getColorRgb('gradient:rainbow')).toBeNull();
    });
});

describe('applyItemThreshold', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    const item: WidgetItem = { id: '1', type: 'fake', color: 'cyan', metadata: { thresholds: SPEC } };

    it('colors the item by its number and marks it', () => {
        stubWidget(fakeWidget(60));
        const colored = applyItemThreshold(item, makeSettings(), CONTEXT);
        expect(colored.color).toBe('hex:ffff00');
        expect(isThresholdColored(colored)).toBe(true);
        expect(isThresholdColored(item)).toBe(false);
    });

    it('blends at ansi256 and truecolor but steps at ansi16', () => {
        stubWidget(fakeWidget(65));
        const blended = { ...item, metadata: { thresholds: SPEC, thresholdBlend: 'true' } };
        expect(applyItemThreshold(blended, makeSettings({ colorLevel: 2 }), CONTEXT).color).not.toBe('hex:ffff00');
        expect(applyItemThreshold(blended, makeSettings({ colorLevel: 1 }), CONTEXT).color).toBe('hex:ffff00');
    });

    it('leaves the item alone with no number, no opt-in or no stops', () => {
        stubWidget(fakeWidget(null));
        expect(applyItemThreshold(item, makeSettings(), CONTEXT)).toBe(item);

        vi.restoreAllMocks();
        stubWidget(fakeWidget(60, false));
        expect(supportsThresholds(fakeWidget(60, false))).toBe(false);
        expect(applyItemThreshold(item, makeSettings(), CONTEXT)).toBe(item);

        const plain: WidgetItem = { id: '2', type: 'fake' };
        expect(applyItemThreshold(plain, makeSettings(), CONTEXT)).toBe(plain);
    });

    it('returns the lines untouched when no item has thresholds', () => {
        const lines: WidgetItem[][] = [[{ id: '1', type: 'model' }]];
        expect(applyThresholdColors(lines, makeSettings(), CONTEXT)).toBe(lines);
    });
});

describe('threshold colors in the rendered line', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    function renderLine(items: WidgetItem[], settings: Settings): string {
        const lines = applyThresholdColors([items], settings, CONTEXT);
        const preRendered = preRenderAllWidgets(lines, settings, CONTEXT);
        const widths = calculateMaxWidthsFromPreRendered(preRendered, settings);
        return renderStatusLine(lines[0] ?? [], settings, { ...CONTEXT, lineIndex: 0 }, preRendered[0] ?? [], widths);
    }

    const item: WidgetItem = { id: '1', type: 'fake', color: 'hex:0000ff', metadata: { thresholds: SPEC } };
    const RED = '\x1b[38;2;255;0;0m';
    const BLUE = '\x1b[38;2;0;0;255m';

    it('replaces the item color', () => {
        stubWidget(fakeWidget(90));
        const line = renderLine([item], makeSettings());
        expect(line).toContain(RED);
        expect(line).not.toContain(BLUE);
    });

    it('stands over a Powerline theme', () => {
        stubWidget(fakeWidget(90));
        const settings = makeSettings({ powerline: { ...DEFAULT_SETTINGS.powerline, enabled: true, theme: 'nord' } });
        expect(renderLine([item], settings)).toContain(RED);
    });

    it('gives way to a global foreground override', () => {
        stubWidget(fakeWidget(90));
        const line = renderLine([item], makeSettings({ overrideForegroundColor: 'hex:00ffff' }));
        expect(line).toContain('\x1b[38;2;0;255;255m');
        expect(line).not.toContain(RED);
    });
});

describe('applyItemThreshold with a timer\'s preset', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('turns Cache Timer from yellow to red as it drops under a minute', () => {
        const now = 1800000000000;
        vi.spyOn(Date, 'now').mockReturnValue(now);
        const item: WidgetItem = { id: '1', type: 'cache-timer', color: 'brightCyan', metadata: { thresholds: '0:red,60:yellow,120:green' } };
        const at = (seconds: number): RenderContext => ({ data: { prompt_cache: { ttl: '5m', expires_at: now / 1000 + seconds } } });

        // The countdown keeps a 5 s safety margin off the reported expiry
        expect(applyItemThreshold(item, makeSettings(), at(205)).color).toBe('green');
        expect(applyItemThreshold(item, makeSettings(), at(66)).color).toBe('yellow');
        expect(applyItemThreshold(item, makeSettings(), at(64)).color).toBe('red');
    });
});
