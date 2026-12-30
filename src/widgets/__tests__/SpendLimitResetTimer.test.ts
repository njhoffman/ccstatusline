import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi
} from 'vitest';

import type { RenderContext } from '../../types/RenderContext';
import { DEFAULT_SETTINGS } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import { getWidget } from '../../utils/widgets';
import { SpendLimitResetTimerWidget } from '../SpendLimitResetTimer';
import { getSpendLimitPeriodStartMs } from '../shared/spend-limit-period';

import { runUsageTimerEditorSuite } from './helpers/usage-widget-suites';

// 2026-03-21 12:00 UTC: 10d 12hr before a monthly limit resets on April 1st,
// in a period that began March 1st (20.5 of its 31 days gone)
const NOW_MS = Date.UTC(2026, 2, 21, 12, 0);
const RESET_AT = '2026-04-01T00:00:00.000Z';
const MONTHLY: RenderContext = { usageData: { spendLimitUsage: 40, spendLimitResetAt: RESET_AT, spendLimitPeriod: 'monthly' } };
const ELAPSED_PERCENT = (20.5 / 31) * 100;

const item = (metadata?: Record<string, string>): WidgetItem => ({ id: 'spend-reset', type: 'spend-limit-reset-timer', ...(metadata ? { metadata } : {}) });

function render(widgetItem: WidgetItem, context: RenderContext): string | null {
    return new SpendLimitResetTimerWidget().render(widgetItem, context, DEFAULT_SETTINGS);
}

describe('SpendLimitResetTimerWidget', () => {
    beforeEach(() => {
        vi.spyOn(Date, 'now').mockReturnValue(NOW_MS);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('is registered with the other usage widgets', () => {
        const widget = getWidget('spend-limit-reset-timer');

        expect(widget).toBeInstanceOf(SpendLimitResetTimerWidget);
        expect(widget?.getCategory()).toBe('Usage');
        expect(widget?.getDetails?.()).toContain('spend limit');
    });

    it('shows the time left, in days by default and hours only when chosen', () => {
        expect(render(item(), MONTHLY)).toBe('Spend Reset: 10d 12hr');
        expect(render(item({ compact: 'true' }), MONTHLY)).toBe('Spend Reset: 10d12h');
        expect(render(item({ hours: 'true' }), MONTHLY)).toBe('Spend Reset: 252hr');
        expect(render({ ...item(), rawValue: true }, MONTHLY)).toBe('10d 12hr');
    });

    it('shows the reset date and time in date mode', () => {
        expect(render(item({ absolute: 'true' }), MONTHLY)).toBe('Spend Reset: 2026-04-01 00:00 UTC');
        expect(render(item({ absolute: 'true', compact: 'true' }), MONTHLY)).toBe('Spend Reset: 04-01 00:00Z');
    });

    it('says the limit has reset once its reset time has passed', () => {
        vi.spyOn(Date, 'now').mockReturnValue(Date.parse(RESET_AT) + 60 * 1000);

        expect(render(item(), MONTHLY)).toBe('Spend Reset: reset');
        expect(render(item({ display: 'progress' }), MONTHLY)).toBe('Spend Reset reset');
    });

    it('renders nothing without a reported reset time, like the other spend limit widgets', () => {
        expect(render(item(), {})).toBeNull();
        expect(render(item(), { usageData: { spendLimitUsage: 40 } })).toBeNull();
        expect(render(item(), { usageData: { spendLimitResetAt: 'not a date' } })).toBeNull();
        expect(render(item(), { usageData: { error: 'timeout' } })).toBeNull();
    });

    it('fills its bars with the share of the period gone by, or left when inverted', () => {
        const widget = new SpendLimitResetTimerWidget();

        expect(render(item({ display: 'progress-short' }), MONTHLY)).toMatch(/^Spend Reset \[.+\] 66\.1%$/);
        expect(widget.getNumericValue(MONTHLY, item({ display: 'progress' }))).toBeCloseTo(ELAPSED_PERCENT);
        expect(widget.getNumericValue(MONTHLY, item({ display: 'progress', invert: 'true' }))).toBeCloseTo(100 - ELAPSED_PERCENT);
    });

    it('shows the time left in a bar mode when the period is unknown', () => {
        const unknownPeriod: RenderContext = { usageData: { spendLimitResetAt: RESET_AT, spendLimitPeriod: 'fortnightly' } };
        const noPeriod: RenderContext = { usageData: { spendLimitResetAt: RESET_AT } };

        expect(render(item({ display: 'progress' }), unknownPeriod)).toBe('Spend Reset 10d 12hr');
        expect(render(item({ display: 'slider' }), noPeriod)).toBe('Spend Reset 10d 12hr');
        expect(new SpendLimitResetTimerWidget().getNumericValue(noPeriod, item({ display: 'progress' }))).toBe(15120);
    });

    it('reports the minutes left in time and date modes, null without data', () => {
        const widget = new SpendLimitResetTimerWidget();

        expect(widget.getNumericValue(MONTHLY, item())).toBe(15120);
        expect(widget.getNumericValue(MONTHLY, item({ absolute: 'true' }))).toBe(15120);
        expect(widget.getNumericValue({}, item())).toBeNull();
        expect(widget.getThresholdPreset(item())).toEqual([]);
    });

    it('renders a sample in the preview', () => {
        expect(render(item(), { isPreview: true })).toBe('Spend Reset: 12d 4hr');
        expect(render(item({ display: 'progress-short' }), { isPreview: true })).toMatch(/^Spend Reset \[.+\] 60\.0%$/);
    });

    it('lists its options in the editor', () => {
        const widget = new SpendLimitResetTimerWidget();

        expect(widget.getEditorDisplay(item({ absolute: 'true', hour12: 'true' })).modifierText).toBe('(date, 12hr)');
        expect(widget.getEditorDisplay(item({ hours: 'true' })).modifierText).toBe('(hours only)');
        expect(widget.handleEditorAction('toggle-hours', item())?.metadata?.hours).toBe('true');
    });

    runUsageTimerEditorSuite({
        baseItem: item(),
        createWidget: () => new SpendLimitResetTimerWidget(),
        expectedDisplayName: 'Spend Limit Reset Timer',
        expectedTimeKeybinds: [
            { key: 'p', label: '(p)rogress toggle', action: 'toggle-progress' },
            { key: 's', label: '(s)hort time', action: 'toggle-compact' },
            { key: 't', label: '(t)imestamp', action: 'toggle-date' },
            { key: 'o', label: '(o)nly hours', action: 'toggle-hours' }
        ],
        supportsDateMode: true,
        supportsSliderMode: true,
        expectedModifierText: '(medium bar, inverted)',
        expectedProgressKeybinds: [
            { key: 'p', label: '(p)rogress toggle', action: 'toggle-progress' },
            { key: 'v', label: 'in(v)ert fill', action: 'toggle-invert' }
        ],
        modifierItem: item({ display: 'progress-short', invert: 'true' })
    });
});

describe('getSpendLimitPeriodStartMs', () => {
    it('steps back one period, by the calendar for months and years', () => {
        const reset = Date.UTC(2026, 3, 1);

        expect(getSpendLimitPeriodStartMs('daily', reset)).toBe(Date.UTC(2026, 2, 31));
        expect(getSpendLimitPeriodStartMs('week', reset)).toBe(Date.UTC(2026, 2, 25));
        expect(getSpendLimitPeriodStartMs('monthly', reset)).toBe(Date.UTC(2026, 2, 1));
        expect(getSpendLimitPeriodStartMs('Month', reset)).toBe(Date.UTC(2026, 2, 1));
        expect(getSpendLimitPeriodStartMs('yearly', reset)).toBe(Date.UTC(2025, 3, 1));
    });

    it('keeps a month-end reset within the shorter month before it', () => {
        expect(getSpendLimitPeriodStartMs('monthly', Date.UTC(2026, 2, 31))).toBe(Date.UTC(2026, 1, 28));
    });

    it('knows no start for an unknown or missing period', () => {
        expect(getSpendLimitPeriodStartMs('fortnightly', Date.UTC(2026, 3, 1))).toBeNull();
        expect(getSpendLimitPeriodStartMs(undefined, Date.UTC(2026, 3, 1))).toBeNull();
    });
});
