import {
    describe,
    expect,
    it
} from 'vitest';

import { DEFAULT_SETTINGS } from '../../../types/Settings';
import type { WidgetItem } from '../../../types/Widget';
import { formatUsageBar as formatWithEnv } from '../usage-display';

const item = (display?: string, extra: Record<string, string> = {}): WidgetItem => ({ id: 'u', type: 'session-usage', metadata: display ? { display, ...extra } : undefined });

type Cursor = () => { cursorPercent: number } | undefined;
const formatUsageBar = (widget: WidgetItem, percent: number, format: object, getCursor?: Cursor, settings = DEFAULT_SETTINGS) => formatWithEnv(widget, percent, format, { item: widget, settings, context: {} }, getCursor);

describe('formatUsageBar', () => {
    it('formats each bar mode with its width and the percentage', () => {
        expect(formatUsageBar(item('progress'), 50, {})).toBe(`[${'█'.repeat(16)}${'░'.repeat(16)}] 50.0%`);
        expect(formatUsageBar(item('progress-short'), 50, {})).toBe(`[${'█'.repeat(8)}${'░'.repeat(8)}] 50.0%`);
        expect(formatUsageBar(item('slider'), 50, {})).toBe(`${'▓'.repeat(5)}${'░'.repeat(5)} 50.0%`);
        expect(formatUsageBar(item('slider-only'), 50, {})).toBe(`${'▓'.repeat(5)}${'░'.repeat(5)}`);
        expect(formatUsageBar(item('line'), 50, {})).toBe(`${'━'.repeat(8)}${'─'.repeat(8)} 50.0%`);
    });

    it('returns null outside the bar modes, without asking for the cursor', () => {
        let asked = false;
        expect(formatUsageBar(item(), 50, {}, () => {
            asked = true;
            return { cursorPercent: 10 };
        })).toBeNull();
        expect(asked).toBe(false);
    });

    it('draws the time cursor when given one', () => {
        expect(formatUsageBar(item('slider-only'), 50, {}, () => ({ cursorPercent: 90 }))).toBe(`${'▓'.repeat(5)}${'░'.repeat(4)}│`);
    });

    it('draws the glyphs of the widget\'s style, else the global one, keeping the mode\'s brackets', () => {
        expect(formatUsageBar(item('progress-short', { barStyle: 'dots' }), 50, {})).toBe(`[${'●'.repeat(8)}${'○'.repeat(8)}] 50.0%`);
        expect(formatUsageBar(item('line'), 50, {}, undefined, { ...DEFAULT_SETTINGS, barStyle: 'ascii' })).toBe(`${'#'.repeat(8)}${'-'.repeat(8)} 50.0%`);
        expect(formatUsageBar(item('slider', { barStyle: 'thin' }), 50, {}, undefined, { ...DEFAULT_SETTINGS, barStyle: 'ascii' })).toBe(`${'▂'.repeat(5)}${'▁'.repeat(5)} 50.0%`);
    });
});
