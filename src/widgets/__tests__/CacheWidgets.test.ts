import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi
} from 'vitest';

import type { RenderContext } from '../../types';
import { DEFAULT_SETTINGS } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import * as renderer from '../../utils/renderer';
import { HIT_RATE_PRESET } from '../../utils/threshold-colors';

async function loadWidgets() {
    const [
        { CacheHitRateWidget },
        { CacheReadWidget },
        { CacheWriteWidget }
    ] = await Promise.all([
        import('../CacheHitRate'),
        import('../CacheRead'),
        import('../CacheWrite')
    ]);

    return {
        CacheHitRateWidget,
        CacheReadWidget,
        CacheWriteWidget
    };
}

const turnItem = (type: string, extra: Partial<WidgetItem> = {}): WidgetItem => ({ id: type, type, ...extra });
const sessionItem = (type: string, extra: Partial<WidgetItem> = {}): WidgetItem => ({
    id: type,
    type,
    metadata: { cacheScopeSession: 'true' },
    ...extra
});

describe('Cache widgets', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        vi.spyOn(renderer, 'formatTokens').mockImplementation((value: number) => `fmt:${value}`);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('renders turn-scope values from context_window.current_usage by default', async () => {
        const w = await loadWidgets();
        const context: RenderContext = {
            data: {
                context_window: {
                    current_usage: {
                        input_tokens: 500,
                        output_tokens: 100,
                        cache_creation_input_tokens: 2000,
                        cache_read_input_tokens: 8000
                    }
                }
            }
        };

        // context = 500 + 8000 + 2000 = 10500
        expect(new w.CacheHitRateWidget().render(turnItem('cache-hit-rate'), context, DEFAULT_SETTINGS)).toBe('Cache Hit: 80.0%');
        expect(new w.CacheReadWidget().render(turnItem('cache-read'), context, DEFAULT_SETTINGS)).toBe('Cache Read: fmt:8000 (76.2%)');
        expect(new w.CacheWriteWidget().render(turnItem('cache-write'), context, DEFAULT_SETTINGS)).toBe('Cache Write: fmt:2000 (19.0%)');
    });

    it('renders session-scope values from tokenMetrics when the scope flag is set', async () => {
        const w = await loadWidgets();
        const context: RenderContext = {
            data: {
                context_window: {
                    current_usage: {
                        input_tokens: 500,
                        output_tokens: 100,
                        cache_creation_input_tokens: 2000,
                        cache_read_input_tokens: 8000
                    }
                }
            },
            tokenMetrics: {
                inputTokens: 1000,
                outputTokens: 200,
                cachedTokens: 10000,
                cacheReadTokens: 6000,
                cacheCreationTokens: 4000,
                totalTokens: 11200,
                contextLength: 11000
            }
        };

        // session context = 1000 + 6000 + 4000 = 11000
        expect(new w.CacheHitRateWidget().render(sessionItem('cache-hit-rate'), context, DEFAULT_SETTINGS)).toBe('Cache Hit: 60.0%');
        expect(new w.CacheReadWidget().render(sessionItem('cache-read'), context, DEFAULT_SETTINGS)).toBe('Cache Read: fmt:6000 (54.5%)');
        expect(new w.CacheWriteWidget().render(sessionItem('cache-write'), context, DEFAULT_SETTINGS)).toBe('Cache Write: fmt:4000 (36.4%)');
    });

    it('renders raw values without labels', async () => {
        const w = await loadWidgets();
        const context: RenderContext = {
            data: {
                context_window: {
                    current_usage: {
                        input_tokens: 500,
                        cache_creation_input_tokens: 2000,
                        cache_read_input_tokens: 8000
                    }
                }
            }
        };

        expect(new w.CacheHitRateWidget().render(turnItem('cache-hit-rate', { rawValue: true }), context, DEFAULT_SETTINGS)).toBe('80.0%');
        expect(new w.CacheReadWidget().render(turnItem('cache-read', { rawValue: true }), context, DEFAULT_SETTINGS)).toBe('fmt:8000 (76.2%)');
        expect(new w.CacheWriteWidget().render(turnItem('cache-write', { rawValue: true }), context, DEFAULT_SETTINGS)).toBe('fmt:2000 (19.0%)');
    });

    it('renders n/a when the turn data source is missing by default', async () => {
        const w = await loadWidgets();
        const context: RenderContext = {};

        expect(new w.CacheHitRateWidget().render(turnItem('cache-hit-rate'), context, DEFAULT_SETTINGS)).toBe('Cache Hit: n/a');
        expect(new w.CacheReadWidget().render(turnItem('cache-read'), context, DEFAULT_SETTINGS)).toBe('Cache Read: n/a');
        expect(new w.CacheWriteWidget().render(turnItem('cache-write'), context, DEFAULT_SETTINGS)).toBe('Cache Write: n/a');
        expect(new w.CacheHitRateWidget().render(turnItem('cache-hit-rate', { rawValue: true }), context, DEFAULT_SETTINGS)).toBe('n/a');
    });

    it('hides missing turn data when hide-when-empty is enabled', async () => {
        const w = await loadWidgets();
        const context: RenderContext = {};
        const hidden = { metadata: { hide: 'empty' } };

        expect(new w.CacheHitRateWidget().render(turnItem('cache-hit-rate', hidden), context, DEFAULT_SETTINGS)).toBeNull();
        expect(new w.CacheReadWidget().render(turnItem('cache-read', hidden), context, DEFAULT_SETTINGS)).toBeNull();
        expect(new w.CacheWriteWidget().render(turnItem('cache-write', hidden), context, DEFAULT_SETTINGS)).toBeNull();
    });

    it('renders zero cache values by default', async () => {
        const w = await loadWidgets();
        const context: RenderContext = {
            data: {
                context_window: {
                    current_usage: {
                        input_tokens: 0,
                        cache_creation_input_tokens: 0,
                        cache_read_input_tokens: 0
                    }
                }
            }
        };

        // Token widgets drop percentages when there is no prompt-context denominator.
        expect(new w.CacheHitRateWidget().render(turnItem('cache-hit-rate'), context, DEFAULT_SETTINGS)).toBe('Cache Hit: 0.0%');
        expect(new w.CacheHitRateWidget().render(turnItem('cache-hit-rate', { numberFormat: { style: 'whole' } }), context, DEFAULT_SETTINGS)).toBe('Cache Hit: 0%');
        expect(new w.CacheReadWidget().render(turnItem('cache-read'), context, DEFAULT_SETTINGS)).toBe('Cache Read: fmt:0');
        expect(new w.CacheWriteWidget().render(turnItem('cache-write'), context, DEFAULT_SETTINGS)).toBe('Cache Write: fmt:0');
    });

    it('hides zero cache values when hide-when-empty is enabled', async () => {
        const w = await loadWidgets();
        const context: RenderContext = {
            data: {
                context_window: {
                    current_usage: {
                        input_tokens: 0,
                        cache_creation_input_tokens: 0,
                        cache_read_input_tokens: 0
                    }
                }
            }
        };
        const hidden = { metadata: { hide: 'empty' } };

        expect(new w.CacheHitRateWidget().render(turnItem('cache-hit-rate', hidden), context, DEFAULT_SETTINGS)).toBeNull();
        expect(new w.CacheReadWidget().render(turnItem('cache-read', hidden), context, DEFAULT_SETTINGS)).toBeNull();
        expect(new w.CacheWriteWidget().render(turnItem('cache-write', hidden), context, DEFAULT_SETTINGS)).toBeNull();
    });

    it('hides per-widget zero values when hide-when-empty is enabled', async () => {
        const w = await loadWidgets();
        const context: RenderContext = {
            data: {
                context_window: {
                    current_usage: {
                        input_tokens: 500,
                        cache_creation_input_tokens: 2000,
                        cache_read_input_tokens: 0
                    }
                }
            }
        };
        const hidden = { metadata: { hide: 'empty' } };

        expect(new w.CacheHitRateWidget().render(turnItem('cache-hit-rate', hidden), context, DEFAULT_SETTINGS)).toBeNull();
        expect(new w.CacheReadWidget().render(turnItem('cache-read', hidden), context, DEFAULT_SETTINGS)).toBeNull();
        expect(new w.CacheWriteWidget().render(turnItem('cache-write', hidden), context, DEFAULT_SETTINGS)).toBe('Cache Write: fmt:2000 (80.0%)');
    });

    it('exposes the scope keybind and the empty hideable state', async () => {
        const w = await loadWidgets();
        const widget = new w.CacheHitRateWidget();
        expect(widget.getCustomKeybinds()).toEqual([
            { key: 't', label: '(t)urn/session', action: 'toggle-cache-scope' }
        ]);
        expect(widget.getHideableStates().map(state => state.key)).toEqual(['empty']);

        const toggled = widget.handleEditorAction('toggle-cache-scope', turnItem('cache-hit-rate'));
        expect(toggled?.metadata?.cacheScopeSession).toBe('true');

        expect(widget.getEditorDisplay(turnItem('cache-hit-rate')).modifierText).toBeUndefined();
        expect(widget.getEditorDisplay(sessionItem('cache-hit-rate')).modifierText).toBe('(session)');
    });

    it('renders preview labels and raw values', async () => {
        const w = await loadWidgets();
        const context: RenderContext = { isPreview: true };

        expect(new w.CacheHitRateWidget().render(turnItem('cache-hit-rate'), context, DEFAULT_SETTINGS)).toBe('Cache Hit: 87.0%');
        expect(new w.CacheReadWidget().render(turnItem('cache-read', { rawValue: true }), context, DEFAULT_SETTINGS)).toBe('fmt:12000 (64.0%)');
        expect(new w.CacheWriteWidget().render(turnItem('cache-write'), context, DEFAULT_SETTINGS)).toBe('Cache Write: fmt:3000 (16.0%)');
    });

    it('formats every preview sample with the selected styles', async () => {
        const w = await loadWidgets();
        const context: RenderContext = { isPreview: true };
        const numberFormat = { style: 'whole' as const };

        expect(new w.CacheHitRateWidget().render(turnItem('cache-hit-rate', { numberFormat }), context, DEFAULT_SETTINGS)).toBe('Cache Hit: 87%');
        expect(new w.CacheReadWidget().render(turnItem('cache-read', { numberFormat }), context, DEFAULT_SETTINGS)).toBe('Cache Read: fmt:12000 (64%)');
        expect(new w.CacheWriteWidget().render(turnItem('cache-write', { numberFormat }), context, DEFAULT_SETTINGS)).toBe('Cache Write: fmt:3000 (16%)');

        expect(renderer.formatTokens).toHaveBeenNthCalledWith(1, 12000, numberFormat);
        expect(renderer.formatTokens).toHaveBeenNthCalledWith(2, 3000, numberFormat);
    });
});

describe('Cache widgets threshold colors', () => {
    const context: RenderContext = {
        data: {
            context_window: {
                current_usage: {
                    input_tokens: 500,
                    output_tokens: 100,
                    cache_creation_input_tokens: 2000,
                    cache_read_input_tokens: 8000
                }
            }
        },
        tokenMetrics: {
            inputTokens: 1000,
            outputTokens: 200,
            cachedTokens: 10000,
            cacheReadTokens: 6000,
            cacheCreationTokens: 4000,
            totalTokens: 11200,
            contextLength: 0
        }
    };
    const noCacheTraffic: RenderContext = {
        data: {
            context_window: {
                current_usage: {
                    input_tokens: 500,
                    output_tokens: 100,
                    cache_creation_input_tokens: 0,
                    cache_read_input_tokens: 0
                }
            }
        }
    };

    it('Cache Hit Rate reports the hit rate for its scope, 0 with no cache traffic', async () => {
        const w = await loadWidgets();
        const widget = new w.CacheHitRateWidget();

        expect(widget.getNumericValue(context, turnItem('cache-hit-rate'))).toBe(80);
        expect(widget.getNumericValue(context, sessionItem('cache-hit-rate'))).toBe(60);
        expect(widget.getNumericValue(noCacheTraffic, turnItem('cache-hit-rate'))).toBe(0);
        expect(widget.getNumericValue({ isPreview: true }, turnItem('cache-hit-rate'))).toBe(87);
        expect(widget.getNumericValue({}, sessionItem('cache-hit-rate'))).toBeNull();
        expect(widget.getThresholdPreset(turnItem('cache-hit-rate'))).toEqual(HIT_RATE_PRESET);
    });

    it('Cache Read and Cache Write report their token counts, not the shares beside them', async () => {
        const w = await loadWidgets();
        const read = new w.CacheReadWidget();
        const write = new w.CacheWriteWidget();

        expect(read.getNumericValue(context, turnItem('cache-read'))).toBe(8000);
        expect(read.getNumericValue(context, sessionItem('cache-read'))).toBe(6000);
        expect(read.getNumericValue({ isPreview: true }, turnItem('cache-read'))).toBe(12000);
        expect(read.getNumericValue({}, sessionItem('cache-read'))).toBeNull();
        expect(read.getThresholdPreset(turnItem('cache-read'))).toEqual([]);

        expect(write.getNumericValue(context, turnItem('cache-write'))).toBe(2000);
        expect(write.getNumericValue(context, sessionItem('cache-write'))).toBe(4000);
        expect(write.getNumericValue({ isPreview: true }, turnItem('cache-write'))).toBe(3000);
        expect(write.getNumericValue({}, sessionItem('cache-write'))).toBeNull();
        expect(write.getThresholdPreset(turnItem('cache-write'))).toEqual([]);
    });
});

describe('Cache Hit Rate source', () => {
    const TOKEN_METRICS = {
        inputTokens: 1000,
        outputTokens: 200,
        cachedTokens: 10000,
        cacheReadTokens: 6000,
        cacheCreationTokens: 4000,
        totalTokens: 11200,
        contextLength: 11000
    };
    const CURRENT_USAGE = { input_tokens: 500, output_tokens: 100, cache_creation_input_tokens: 2000, cache_read_input_tokens: 8000 };
    const reported = (hitRatio: number | null): RenderContext => ({
        data: { context_window: { current_usage: CURRENT_USAGE }, prompt_cache: { hit_ratio: hitRatio } },
        tokenMetrics: TOKEN_METRICS
    });
    const forced = sessionItem('cache-hit-rate', { metadata: { cacheScopeSession: 'true', cacheSourceTranscript: 'true' } });

    it('uses Claude Code\'s reported hit ratio for the session, as a percentage', async () => {
        const widget = new (await loadWidgets()).CacheHitRateWidget();

        expect(widget.render(sessionItem('cache-hit-rate'), reported(0.91), DEFAULT_SETTINGS)).toBe('Cache Hit: 91.0%');
        expect(widget.getNumericValue(reported(0.91), sessionItem('cache-hit-rate'))).toBeCloseTo(91);
        // No transcript metrics needed
        expect(widget.render(sessionItem('cache-hit-rate'), { data: { prompt_cache: { hit_ratio: 0.5 } } }, DEFAULT_SETTINGS)).toBe('Cache Hit: 50.0%');
    });

    it('falls back to the transcript totals without a reported ratio', async () => {
        const widget = new (await loadWidgets()).CacheHitRateWidget();

        expect(widget.render(sessionItem('cache-hit-rate'), reported(null), DEFAULT_SETTINGS)).toBe('Cache Hit: 60.0%');
        expect(widget.render(sessionItem('cache-hit-rate'), { data: {}, tokenMetrics: TOKEN_METRICS }, DEFAULT_SETTINGS)).toBe('Cache Hit: 60.0%');
    });

    it('uses the transcript totals when the transcript source is forced', async () => {
        const widget = new (await loadWidgets()).CacheHitRateWidget();

        expect(widget.render(forced, reported(0.91), DEFAULT_SETTINGS)).toBe('Cache Hit: 60.0%');
        expect(widget.getNumericValue(reported(0.91), forced)).toBe(60);
    });

    it('keeps the turn scope on the payload\'s current usage', async () => {
        const widget = new (await loadWidgets()).CacheHitRateWidget();

        expect(widget.render(turnItem('cache-hit-rate'), reported(0.91), DEFAULT_SETTINGS)).toBe('Cache Hit: 80.0%');
    });

    it('toggles the source in the session scope and names it in the item list', async () => {
        const widget = new (await loadWidgets()).CacheHitRateWidget();
        const on = widget.handleEditorAction('toggle-cache-hit-source', sessionItem('cache-hit-rate'));
        const off = widget.handleEditorAction('toggle-cache-hit-source', on ?? sessionItem('cache-hit-rate'));

        expect(on?.metadata).toEqual({ cacheScopeSession: 'true', cacheSourceTranscript: 'true' });
        expect(off?.metadata).toEqual({ cacheScopeSession: 'true' });
        expect(widget.getEditorDisplay(forced).modifierText).toBe('(session, transcript)');
        expect(widget.getEditorDisplay(sessionItem('cache-hit-rate')).modifierText).toBe('(session)');
        expect(widget.getCustomKeybinds(sessionItem('cache-hit-rate')).map(keybind => keybind.key)).toEqual(['t', 's']);
        expect(widget.getCustomKeybinds(turnItem('cache-hit-rate')).map(keybind => keybind.key)).toEqual(['t']);
    });

    it('clamps a reported ratio to 0-100%', async () => {
        const widget = new (await loadWidgets()).CacheHitRateWidget();

        expect(widget.render(sessionItem('cache-hit-rate'), reported(1.2), DEFAULT_SETTINGS)).toBe('Cache Hit: 100.0%');
    });
});
