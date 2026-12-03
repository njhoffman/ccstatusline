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
import {
    REMAINING_PERCENT_PRESET,
    USED_PERCENT_PRESET
} from '../../utils/threshold-colors';
import * as usage from '../../utils/usage';
import type { UsageWindowMetrics } from '../../utils/usage-types';
import { WeeklyUsageWidget } from '../WeeklyUsage';

import { runUsagePercentWidgetSuite } from './helpers/usage-widget-suites';

let mockGetUsageErrorMessage: { mockReturnValue: (value: string) => void };
const usageErrorMessageMock = {
    mockReturnValue(value: string): void {
        mockGetUsageErrorMessage.mockReturnValue(value);
    }
};

const halfElapsedWindow: UsageWindowMetrics = {
    sessionDurationMs: 604800000,
    elapsedMs: 302400000,
    remainingMs: 302400000,
    elapsedPercent: 50,
    remainingPercent: 50
};

function render(widget: WeeklyUsageWidget, item: WidgetItem, context: RenderContext = {}): string | null {
    return widget.render(item, context, DEFAULT_SETTINGS);
}

describe('WeeklyUsageWidget', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        mockGetUsageErrorMessage = vi.spyOn(usage, 'getUsageErrorMessage');
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('renders the time cursor in short bar modes', () => {
        const widget = new WeeklyUsageWidget();
        const context: RenderContext = { usageData: { weeklyUsage: 20 } };

        vi.spyOn(usage, 'resolveWeeklyUsageWindow').mockReturnValue(halfElapsedWindow);

        expect(render(widget, {
            id: 'weekly',
            type: 'weekly-usage',
            metadata: { cursor: 'true', display: 'slider' }
        }, context)).toBe('Weekly: ▓▓░░░│░░░░ 20.0%');
        expect(render(widget, {
            id: 'weekly',
            type: 'weekly-usage',
            metadata: { cursor: 'true', display: 'slider-only' }
        }, context)).toBe('Weekly: ▓▓░░░│░░░░');
    });

    runUsagePercentWidgetSuite({
        baseItem: { id: 'weekly', type: 'weekly-usage' },
        createWidget: () => new WeeklyUsageWidget(),
        errorMessageMock: usageErrorMessageMock,
        expectedInvertedTime: 'Weekly: 57.9%',
        expectedModifierText: '(long bar, remaining)',
        expectedPreviewInvertedTime: 'Weekly: 88.0%',
        expectedProgress: 'Weekly: [███████████████████░░░░░░░░░░░░░] 57.9%',
        expectedRawInvertedTime: '57.9%',
        expectedRawProgress: '[███████░░░░░░░░░] 42.1%',
        expectedRawTime: '42.1%',
        expectedTime: 'Weekly: 42.1%',
        expectedWholePercentTime: 'Weekly: 42%',
        modifierItem: {
            id: 'weekly',
            type: 'weekly-usage',
            metadata: { display: 'progress', invert: 'true' }
        },
        progressItem: {
            id: 'weekly',
            type: 'weekly-usage',
            metadata: { display: 'progress', invert: 'true' }
        },
        rawProgressItem: {
            id: 'weekly',
            type: 'weekly-usage',
            rawValue: true,
            metadata: { display: 'progress-short' }
        },
        rawTimeItem: {
            id: 'weekly',
            type: 'weekly-usage',
            rawValue: true
        },
        render,
        usageField: 'weeklyUsage',
        usageValue: 42.06
    });
});

describe('WeeklyUsageWidget threshold colors', () => {
    const widget = new WeeklyUsageWidget();
    const item: WidgetItem = { id: 'weekly', type: 'weekly-usage' };
    const invertedItem: WidgetItem = { ...item, metadata: { invert: 'true' } };

    it('reports the used percentage, or the remaining one when inverted', () => {
        const context: RenderContext = { usageData: { weeklyUsage: 30 } };

        expect(widget.getNumericValue(context, item)).toBe(30);
        expect(widget.getNumericValue(context, invertedItem)).toBe(70);
        // Clamped to 0-100 as the widget shows it
        expect(widget.getNumericValue({ usageData: { weeklyUsage: 140 } }, item)).toBe(100);
    });

    it('reports the preview sample in preview', () => {
        expect(widget.getNumericValue({ isPreview: true }, item)).toBe(12);
        expect(widget.getNumericValue({ isPreview: true }, invertedItem)).toBe(88);
    });

    it('reports nothing without usage data, or when the API failed', () => {
        expect(widget.getNumericValue({ usageData: {} }, item)).toBeNull();
        expect(widget.getNumericValue({ usageData: { error: 'api-error' } }, item)).toBeNull();
    });

    it('starts from the used or remaining percent preset', () => {
        expect(widget.getThresholdPreset(item)).toEqual(USED_PERCENT_PRESET);
        expect(widget.getThresholdPreset(invertedItem)).toEqual(REMAINING_PERCENT_PRESET);
    });
});
