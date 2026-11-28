import {
    describe,
    expect,
    it
} from 'vitest';

import type { RenderContext } from '../../types/RenderContext';
import { DEFAULT_SETTINGS } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import { getWidget } from '../../utils/widgets';
import {
    TurnsUntilCompactionWidget,
    estimateTurnsUntilCompaction
} from '../TurnsUntilCompaction';

describe('estimateTurnsUntilCompaction', () => {
    it('divides the room left by the median growth of the last 5 turns', () => {
        // Room 100k; the last five are 1k, 50k, 10k, 10k, 10k: median 10k
        expect(estimateTurnsUntilCompaction([90000, 1000, 50000, 10000, 10000, 10000], 60000, 160000))
            .toEqual({ kind: 'turns', turns: 10 });
    });

    it('rounds down', () => {
        expect(estimateTurnsUntilCompaction([30000, 30000], 100000, 160000)).toEqual({ kind: 'turns', turns: 2 });
    });

    it('needs 2 finished turns', () => {
        expect(estimateTurnsUntilCompaction([], 100000, 160000)).toBeNull();
        expect(estimateTurnsUntilCompaction([5000], 100000, 160000)).toBeNull();
    });

    it('shows nothing while the context isn\'t growing', () => {
        expect(estimateTurnsUntilCompaction([0, 0, 0], 100000, 160000)).toBeNull();
    });

    it('is due at or past the usable window, whatever the history', () => {
        expect(estimateTurnsUntilCompaction([], 160000, 160000)).toEqual({ kind: 'due' });
        expect(estimateTurnsUntilCompaction([5000, 5000], 170000, 160000)).toEqual({ kind: 'due' });
    });
});

// The Opus [1m] window with the default auto-compact setting
const ONE_MILLION_MODEL = { id: 'claude-opus-5-5[1m]' };

function render(options: { growths?: number[]; contextLength?: number; item?: Partial<WidgetItem>; isPreview?: boolean } = {}): string | null {
    const context: RenderContext = {
        isPreview: options.isPreview,
        data: { model: ONE_MILLION_MODEL },
        tokenMetrics: options.contextLength === undefined
            ? null
            : { inputTokens: 0, outputTokens: 0, cachedTokens: 0, totalTokens: 0, contextLength: options.contextLength },
        turnGrowths: options.growths ?? []
    };
    return new TurnsUntilCompactionWidget().render({ id: '1', type: 'turns-until-compaction', ...options.item }, context, DEFAULT_SETTINGS);
}

describe('TurnsUntilCompactionWidget', () => {
    it('shows the estimate with its label', () => {
        expect(render({ growths: [40000, 40000], contextLength: 260000 })).toMatch(/^Compact in: ~\d+ turns$/);
    });

    it('says turn for one', () => {
        // Growth larger than half the room left: one turn
        expect(render({ growths: [500000, 500000], contextLength: 260000 })).toBe('Compact in: ~1 turn');
    });

    it('shows just the number in raw value mode', () => {
        expect(render({ growths: [500000, 500000], contextLength: 260000, item: { rawValue: true } })).toBe('1');
    });

    it('says compact due past the usable window', () => {
        expect(render({ contextLength: 999000 })).toBe('Compact in: compact due');
        expect(render({ contextLength: 999000, item: { rawValue: true } })).toBe('0');
    });

    it('shows nothing without context or enough turns', () => {
        expect(render({ growths: [40000, 40000] })).toBeNull();
        expect(render({ growths: [40000], contextLength: 260000 })).toBeNull();
    });

    it('hides far-off estimates only when the far state is hidden', () => {
        const far = { growths: [1000, 1000], contextLength: 260000 };

        expect(render(far)).toMatch(/turns$/);
        expect(render({ ...far, item: { metadata: { hide: 'far' } } })).toBeNull();
        expect(render({ growths: [500000, 500000], contextLength: 260000, item: { metadata: { hide: 'far' } } })).toBe('Compact in: ~1 turn');
    });

    it('shows a sample in the preview', () => {
        expect(render({ isPreview: true })).toBe('Compact in: ~6 turns');
    });

    it('is registered under Context', () => {
        const widget = getWidget('turns-until-compaction');

        expect(widget).toBeInstanceOf(TurnsUntilCompactionWidget);
        expect(widget?.getCategory()).toBe('Context');
        expect(widget?.getHideableStates?.().map(state => state.key)).toEqual(['far']);
    });
});
