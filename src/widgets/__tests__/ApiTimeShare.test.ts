import {
    describe,
    expect,
    it
} from 'vitest';

import type {
    RenderContext,
    WidgetItem
} from '../../types';
import { DEFAULT_SETTINGS } from '../../types/Settings';
import { ApiTimeShareWidget } from '../ApiTimeShare';

const item: WidgetItem = { id: 'share', type: 'api-time-share' };

function contextFor(totalMs?: number, apiMs?: number): RenderContext {
    return { data: { cost: { total_duration_ms: totalMs, total_api_duration_ms: apiMs } } };
}

function render(widgetItem: WidgetItem, context: RenderContext): string | null {
    return new ApiTimeShareWidget().render(widgetItem, context, DEFAULT_SETTINGS);
}

describe('ApiTimeShareWidget', () => {
    it('shows API time as a share of clock time', () => {
        // 30 minutes of API time in a 2-hour session
        expect(render(item, contextFor(7_200_000, 1_800_000))).toBe('API: 25%');
        expect(render({ ...item, rawValue: true }, contextFor(7_200_000, 1_800_000))).toBe('25%');
    });

    it('rounds to whole percents', () => {
        expect(render(item, contextFor(300_000, 128_000))).toBe('API: 43%');
    });

    it('stops at 100% when parallel requests add up to more than clock time', () => {
        expect(render(item, contextFor(600_000, 1_500_000))).toBe('API: 100%');
    });

    it('waits for a full minute of session time', () => {
        expect(render(item, contextFor(59_000, 30_000))).toBeNull();
        expect(render(item, contextFor(60_000, 30_000))).toBe('API: 50%');
    });

    it('renders nothing without both durations', () => {
        expect(render(item, {})).toBeNull();
        expect(render(item, contextFor(600_000))).toBeNull();
        expect(render(item, contextFor(undefined, 600_000))).toBeNull();
    });

    it('shows a sample in the preview', () => {
        expect(render(item, { isPreview: true })).toBe('API: 42%');
    });
});

describe('ApiTimeShareWidget threshold colors', () => {
    const widget = new ApiTimeShareWidget();

    it('reports the share as a percentage, the sample in preview', () => {
        expect(widget.getNumericValue(contextFor(200_000, 50_000), item)).toBe(25);
        expect(widget.getNumericValue({ isPreview: true }, item)).toBe(42);
        expect(widget.getNumericValue(contextFor(30_000, 10_000), item)).toBeNull();
        expect(widget.getThresholdPreset(item)).toEqual([]);
    });
});
