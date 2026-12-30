import {
    describe,
    expect,
    it
} from 'vitest';

import type { RenderContext } from '../../types/RenderContext';
import { DEFAULT_SETTINGS } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import { SpendLimitAmountWidget } from '../SpendLimitAmount';

function render(item: WidgetItem, context: RenderContext = {}): string | null {
    return new SpendLimitAmountWidget().render(item, context, DEFAULT_SETTINGS);
}

const baseItem: WidgetItem = { id: 'spend', type: 'spend-limit-amount' };
const amountContext: RenderContext = { usageData: { spendLimitUsage: 62.8, spendLimitUsedUsd: 314.12, spendLimitLimitUsd: 500 } };

describe('SpendLimitAmountWidget', () => {
    it('describes itself', () => {
        const widget = new SpendLimitAmountWidget();

        expect(widget.getDisplayName()).toBe('Spend Limit Amount');
        expect(widget.getCategory()).toBe('Usage');
        expect(widget.getLabelPrefix()).toBe('Spend: ');
        expect(widget.supportsRawValue()).toBe(true);
    });

    it('renders spent and limit in dollars', () => {
        expect(render(baseItem, amountContext)).toBe('Spend: $314.12 / $500.00');
        expect(render({ ...baseItem, rawValue: true }, amountContext)).toBe('$314.12 / $500.00');
    });

    it('applies the number format', () => {
        expect(render({ ...baseItem, numberFormat: { style: 'whole' } }, amountContext)).toBe('Spend: $314 / $500');
    });

    it('renders an exceeded limit', () => {
        const context: RenderContext = { usageData: { spendLimitUsedUsd: 540.5, spendLimitLimitUsd: 500 } };

        expect(render(baseItem, context)).toBe('Spend: $540.50 / $500.00');
    });

    it('renders nothing when the dollar fields are missing', () => {
        expect(render(baseItem, {})).toBeNull();
        expect(render(baseItem, { usageData: { spendLimitUsage: 62.8 } })).toBeNull();
        expect(render(baseItem, { usageData: { spendLimitUsedUsd: 314.12 } })).toBeNull();
        expect(render(baseItem, { usageData: { spendLimitLimitUsd: 500 } })).toBeNull();
    });

    it('ignores usage API errors', () => {
        expect(render(baseItem, { usageData: { error: 'timeout' } })).toBeNull();
    });

    it('renders a preview', () => {
        expect(render(baseItem, { isPreview: true })).toBe('Spend: $314.12 / $500.00');
    });
});

describe('SpendLimitAmountWidget threshold colors', () => {
    const widget = new SpendLimitAmountWidget();

    it('reports the dollars spent, not the limit after them', () => {
        expect(widget.getNumericValue(amountContext, baseItem)).toBe(314.12);
        expect(widget.getNumericValue({ isPreview: true }, baseItem)).toBe(314.12);
        expect(widget.getThresholdPreset(baseItem)).toEqual([]);
    });

    it('reports nothing unless both amounts are known', () => {
        expect(widget.getNumericValue({ usageData: { spendLimitUsage: 62.8 } }, baseItem)).toBeNull();
        expect(widget.getNumericValue({ usageData: { spendLimitUsedUsd: 314.12 } }, baseItem)).toBeNull();
    });
});

describe('SpendLimitAmountWidget period suffix', () => {
    const widget = new SpendLimitAmountWidget();
    const periodItem: WidgetItem = { ...baseItem, metadata: { showPeriod: 'true' } };
    const withPeriod = (period: string | undefined): RenderContext => ({ usageData: { spendLimitUsedUsd: 314.12, spendLimitLimitUsd: 500, ...(period === undefined ? {} : { spendLimitPeriod: period }) } });

    it('leaves the period off by default', () => {
        expect(render(baseItem, withPeriod('monthly'))).toBe('Spend: $314.12 / $500.00');
    });

    it('appends the short period to the limit when turned on', () => {
        expect(render(periodItem, withPeriod('monthly'))).toBe('Spend: $314.12 / $500.00/mo');
        expect(render(periodItem, withPeriod('month'))).toBe('Spend: $314.12 / $500.00/mo');
        expect(render(periodItem, withPeriod('weekly'))).toBe('Spend: $314.12 / $500.00/wk');
        expect(render(periodItem, withPeriod('daily'))).toBe('Spend: $314.12 / $500.00/day');
        expect(render(periodItem, withPeriod('Yearly'))).toBe('Spend: $314.12 / $500.00/yr');
        expect(render({ ...periodItem, rawValue: true, numberFormat: { style: 'whole' } }, withPeriod('monthly'))).toBe('$314 / $500/mo');
    });

    it('adds no suffix for an unknown or missing period', () => {
        expect(render(periodItem, withPeriod('fortnightly'))).toBe('Spend: $314.12 / $500.00');
        expect(render(periodItem, withPeriod(undefined))).toBe('Spend: $314.12 / $500.00');
    });

    it('toggles the suffix in the editor and names it in the item list', () => {
        const on = widget.handleEditorAction('toggle-period', baseItem);
        const off = widget.handleEditorAction('toggle-period', on ?? baseItem);

        expect(widget.getCustomKeybinds().map(keybind => keybind.key)).toEqual(['p']);
        expect(on?.metadata).toEqual({ showPeriod: 'true' });
        expect(off?.metadata).toBeUndefined();
        expect(widget.getEditorDisplay(periodItem).modifierText).toBe('(period)');
        expect(widget.getEditorDisplay(baseItem).modifierText).toBeUndefined();
        expect(widget.handleEditorAction('unknown', baseItem)).toBeNull();
    });

    it('shows the suffix in the preview', () => {
        expect(render(periodItem, { isPreview: true })).toBe('Spend: $314.12 / $500.00/mo');
    });
});
