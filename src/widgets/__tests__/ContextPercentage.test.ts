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
import {
    REMAINING_PERCENT_PRESET,
    USED_PERCENT_PRESET
} from '../../utils/threshold-colors';
import { ContextPercentageWidget } from '../ContextPercentage';

function render(modelId: string | undefined, contextLength: number, rawValue = false, inverse = false) {
    const widget = new ContextPercentageWidget();
    const context: RenderContext = {
        data: modelId ? { model: { id: modelId } } : undefined,
        tokenMetrics: {
            inputTokens: 0,
            outputTokens: 0,
            cachedTokens: 0,
            cacheReadTokens: 0,
            cacheCreationTokens: 0,
            totalTokens: 0,
            contextLength
        }
    };
    const item: WidgetItem = {
        id: 'context-percentage',
        type: 'context-percentage',
        rawValue,
        metadata: inverse ? { inverse: 'true' } : undefined
    };

    return widget.render(item, context, DEFAULT_SETTINGS);
}

describe('ContextPercentageWidget', () => {
    it('toggles inverse metadata and editor modifier', () => {
        const widget = new ContextPercentageWidget();
        const base: WidgetItem = {
            id: 'context-percentage',
            type: 'context-percentage'
        };

        const inverted = widget.handleEditorAction('toggle-inverse', base);
        const cleared = widget.handleEditorAction('toggle-inverse', inverted ?? base);

        expect(inverted?.metadata?.inverse).toBe('true');
        expect(cleared?.metadata?.inverse).toBe('false');
        expect(widget.getEditorDisplay(base).modifierText).toBeUndefined();
        expect(widget.getEditorDisplay({
            ...base,
            metadata: { inverse: 'true' }
        }).modifierText).toBe('(remaining)');
    });

    it('reports the default label for the current used/remaining mode', () => {
        const widget = new ContextPercentageWidget();
        const base: WidgetItem = { id: 'context-percentage', type: 'context-percentage' };

        expect(widget.getLabelPrefix(base)).toBe('Ctx Used: ');
        expect(widget.getLabelPrefix({ ...base, metadata: { inverse: 'true' } })).toBe('Ctx Left: ');
    });

    it('prefers context_window percentage over token metrics when both exist', () => {
        const widget = new ContextPercentageWidget();
        const item: WidgetItem = {
            id: 'context-percentage',
            type: 'context-percentage'
        };
        const context: RenderContext = {
            data: {
                model: { id: 'claude-3-5-sonnet-20241022' },
                context_window: {
                    context_window_size: 200000,
                    used_percentage: 9.3
                }
            },
            tokenMetrics: {
                inputTokens: 0,
                outputTokens: 0,
                cachedTokens: 0,
                cacheReadTokens: 0,
                cacheCreationTokens: 0,
                totalTokens: 0,
                contextLength: 100000
            }
        };

        expect(widget.render(item, context, DEFAULT_SETTINGS)).toBe('Ctx Used: 9.3%');
    });

    it('leaves output tokens out of the percentage worked out from current_usage', () => {
        const widget = new ContextPercentageWidget();
        const item: WidgetItem = {
            id: 'context-percentage',
            type: 'context-percentage'
        };
        const context: RenderContext = {
            data: {
                model: { id: 'claude-sonnet-4-5-20250929' },
                context_window: {
                    context_window_size: 200000,
                    current_usage: {
                        input_tokens: 10000,
                        output_tokens: 30000,
                        cache_creation_input_tokens: 2000,
                        cache_read_input_tokens: 38000
                    }
                }
            }
        };

        expect(widget.render(item, context, DEFAULT_SETTINGS)).toBe('Ctx Used: 25.0%');
    });

    describe('Sonnet 4.5 with 1M context window', () => {
        it('should calculate percentage using 1M denominator for Sonnet 4.5 with [1m] suffix', () => {
            const result = render('claude-sonnet-4-5-20250929[1m]', 42000);
            expect(result).toBe('Ctx Used: 4.2%');
        });

        it('should calculate percentage using 1M denominator for Sonnet 4.5 (raw value) with [1m] suffix', () => {
            const result = render('claude-sonnet-4-5-20250929[1m]', 42000, true);
            expect(result).toBe('4.2%');
        });

        it('should calculate percentage using 1M denominator for 1M context label model IDs', () => {
            const result = render('Opus 4.6 (1M context)', 42000);
            expect(result).toBe('Ctx Used: 4.2%');
        });

        it('should calculate percentage using 1M denominator for 1M in parentheses model IDs', () => {
            const result = render('Opus 4.6 (1M)', 42000);
            expect(result).toBe('Ctx Used: 4.2%');
        });
    });

    it('cycles slider display modes', () => {
        const widget = new ContextPercentageWidget();
        const base: WidgetItem = { id: 'ctx', type: 'context-percentage' };

        const slider = widget.handleEditorAction('toggle-slider', base);
        const sliderOnly = widget.handleEditorAction('toggle-slider', slider ?? base);
        const line = widget.handleEditorAction('toggle-slider', sliderOnly ?? base);
        const none = widget.handleEditorAction('toggle-slider', line ?? base);

        expect(slider?.metadata?.display).toBe('slider');
        expect(sliderOnly?.metadata?.display).toBe('slider-only');
        expect(line?.metadata?.display).toBe('line');
        expect(none?.metadata?.display).toBeUndefined();
    });

    it('renders slider with percentage in slider mode', () => {
        const widget = new ContextPercentageWidget();
        const item: WidgetItem = {
            id: 'ctx',
            type: 'context-percentage',
            metadata: { display: 'slider' }
        };
        const context: RenderContext = {
            data: {
                model: { id: 'claude-3-5-sonnet-20241022' },
                context_window: {
                    context_window_size: 200000,
                    used_percentage: 50
                }
            }
        };

        expect(widget.render(item, context, DEFAULT_SETTINGS)).toBe('Ctx Used: ▓▓▓▓▓░░░░░ 50.0%');
    });

    it('renders slider only in slider-only mode', () => {
        const widget = new ContextPercentageWidget();
        const item: WidgetItem = {
            id: 'ctx',
            type: 'context-percentage',
            metadata: { display: 'slider-only' }
        };
        const context: RenderContext = {
            data: {
                model: { id: 'claude-3-5-sonnet-20241022' },
                context_window: {
                    context_window_size: 200000,
                    used_percentage: 50
                }
            }
        };

        expect(widget.render(item, context, DEFAULT_SETTINGS)).toBe('Ctx Used: ▓▓▓▓▓░░░░░');
    });

    describe('Older models with 200k context window', () => {
        it('should calculate percentage using 200k denominator for older Sonnet 3.5', () => {
            const result = render('claude-3-5-sonnet-20241022', 42000);
            expect(result).toBe('Ctx Used: 21.0%');
        });

        it('should calculate percentage using 200k denominator when model ID is undefined', () => {
            const result = render(undefined, 42000);
            expect(result).toBe('Ctx Used: 21.0%');
        });

        it('should calculate percentage using 200k denominator for unknown model', () => {
            const result = render('claude-unknown-model', 42000);
            expect(result).toBe('Ctx Used: 21.0%');
        });
    });
});

describe('ContextPercentageWidget threshold colors', () => {
    const widget = new ContextPercentageWidget();
    const item: WidgetItem = { id: 'context-percentage', type: 'context-percentage' };
    const inverseItem: WidgetItem = { ...item, metadata: { inverse: 'true' } };
    // 50k of a 200k window: 25% used
    const context: RenderContext = {
        data: { model: { id: 'claude-sonnet-4-5-20250929' } },
        tokenMetrics: {
            inputTokens: 0,
            outputTokens: 0,
            cachedTokens: 0,
            cacheReadTokens: 0,
            cacheCreationTokens: 0,
            totalTokens: 0,
            contextLength: 50000
        }
    };

    it('reports the used percentage, or the remaining one when inverse', () => {
        expect(widget.getNumericValue(context, item)).toBeCloseTo(25);
        expect(widget.getNumericValue(context, inverseItem)).toBeCloseTo(75);
    });

    it('reports the preview sample in preview', () => {
        expect(widget.getNumericValue({ isPreview: true }, item)).toBeCloseTo(9.3);
        expect(widget.getNumericValue({ isPreview: true }, inverseItem)).toBeCloseTo(90.7);
    });

    it('reports nothing without context data', () => {
        expect(widget.getNumericValue({}, item)).toBeNull();
    });

    it('starts from the used or remaining percent preset', () => {
        expect(widget.getThresholdPreset(item)).toEqual(USED_PERCENT_PRESET);
        expect(widget.getThresholdPreset(inverseItem)).toEqual(REMAINING_PERCENT_PRESET);
    });
});
