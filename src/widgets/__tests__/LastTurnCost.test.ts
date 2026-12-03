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
import { getWidget } from '../../utils/widgets';
import { LastTurnCostWidget } from '../LastTurnCost';

const item: WidgetItem = { id: 'turn', type: 'last-turn-cost' };
const widget = new LastTurnCostWidget();

function render(widgetItem: WidgetItem, context: RenderContext): string | null {
    return widget.render(widgetItem, context, DEFAULT_SETTINGS);
}

describe('LastTurnCostWidget', () => {
    it('shows the latest turn\'s cost next to the average', () => {
        expect(render(item, { turnCost: { turnCost: 1.234, averageCost: 0.18 } })).toBe('Turn: $1.23 (avg $0.18)');
    });

    it('drops the average in raw value mode, when it is hidden, or when unknown', () => {
        const context: RenderContext = { turnCost: { turnCost: 0.42, averageCost: 0.18 } };
        expect(render({ ...item, rawValue: true }, context)).toBe('$0.42');
        expect(render({ ...item, metadata: { hideAverage: 'true' } }, context)).toBe('Turn: $0.42');
        expect(render(item, { turnCost: { turnCost: 0.42, averageCost: null } })).toBe('Turn: $0.42');
    });

    it('shows nothing until a turn\'s start is known', () => {
        expect(render(item, { turnCost: { turnCost: null, averageCost: 0.5 } })).toBeNull();
        expect(render(item, { turnCost: null })).toBeNull();
        expect(render(item, {})).toBeNull();
    });

    it('applies the cost number format', () => {
        expect(render({ ...item, numberFormat: { style: 'whole' } }, { turnCost: { turnCost: 2.4, averageCost: 1.1 } })).toBe('Turn: $2 (avg $1)');
    });

    it('toggles the average with (a)', () => {
        const hidden = widget.handleEditorAction('toggle-average', item);
        expect(hidden?.metadata).toEqual({ hideAverage: 'true' });
        expect(widget.getEditorDisplay(hidden ?? item).modifierText).toBe('(no average)');
        expect(widget.getCustomKeybinds(hidden ?? item)[0]?.label).toBe('(a)verage: show');
        expect(widget.handleEditorAction('other', item)).toBeNull();
    });

    it('shows a sample in the preview, and is registered', () => {
        expect(render(item, { isPreview: true })).toBe('Turn: $0.42 (avg $0.18)');
        expect(getWidget('last-turn-cost')).toBeInstanceOf(LastTurnCostWidget);
    });
});

describe('LastTurnCostWidget threshold colors', () => {
    const widget = new LastTurnCostWidget();
    const item: WidgetItem = { id: 'turn', type: 'last-turn-cost' };

    it('reports the turn cost in dollars, not the average', () => {
        expect(widget.getNumericValue({ turnCost: { turnCost: 1.234, averageCost: 0.18 } }, item)).toBe(1.234);
        expect(widget.getNumericValue({ isPreview: true }, item)).toBe(0.42);
        expect(widget.getNumericValue({}, item)).toBeNull();
        expect(widget.getThresholdPreset(item)).toEqual([]);
    });
});
