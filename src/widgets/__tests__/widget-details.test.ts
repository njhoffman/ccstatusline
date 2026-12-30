import {
    describe,
    expect,
    it
} from 'vitest';

import { DEFAULT_SETTINGS } from '../../types/Settings';
import type { WidgetItemType } from '../../types/Widget';
import {
    getAllWidgetTypes,
    getWidget
} from '../../utils/widgets';

// Widgets being reworked on other branches, which bring their own details
// text: Model, Cache Misses, Cache Hit Rate, Spend Limit Amount, Cache Timer,
// Test Progress, and the timers built on shared/limit-timer-widget.ts. They
// may go without details until those branches land; details they do have must
// still say something.
const DETAILS_FROM_OTHER_BRANCHES: ReadonlySet<WidgetItemType> = new Set<WidgetItemType>([
    'model',
    'cache-misses',
    'cache-hit-rate',
    'spend-limit-amount',
    'cache-timer',
    'test-progress',
    'block-limit-timer',
    'weekly-limit-timer',
    'fable-weekly-limit-timer'
]);

// Every widget in the manifest; the separators are layout items, not widgets
const widgetTypes = getAllWidgetTypes(DEFAULT_SETTINGS).filter(type => getWidget(type) !== null);
const required = widgetTypes.filter(type => !DETAILS_FROM_OTHER_BRANCHES.has(type));

describe('widget details', () => {
    it('covers the whole manifest', () => {
        expect(widgetTypes.length).toBeGreaterThan(100);
    });

    it('allow-lists only widgets in the manifest', () => {
        for (const type of DETAILS_FROM_OTHER_BRANCHES) {
            expect(widgetTypes).toContain(type);
        }
    });

    it.each(required)('%s explains itself in the items editor', (type) => {
        const widget = getWidget(type);
        expect(typeof widget?.getDetails).toBe('function');
        expect(widget?.getDetails?.().trim()).not.toBe('');
    });

    it.each([...DETAILS_FROM_OTHER_BRANCHES])('%s says something when it has details', (type) => {
        const widget = getWidget(type);
        if (widget?.getDetails) {
            expect(widget.getDetails().trim()).not.toBe('');
        }
    });

    it('keeps details distinct from the one-line description', () => {
        for (const type of widgetTypes) {
            const widget = getWidget(type);
            const details = widget?.getDetails?.();
            if (details !== undefined) {
                expect(details).not.toBe(widget?.getDescription());
            }
        }
    });
});
