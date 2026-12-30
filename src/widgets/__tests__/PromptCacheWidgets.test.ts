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
import type { StatusJSON } from '../../types/StatusJSON';
import type { WidgetItem } from '../../types/Widget';
import { resolveThresholdColor } from '../../utils/threshold-colors';
import { getWidget } from '../../utils/widgets';
import { CacheIfColdWidget } from '../CacheIfCold';
import { CacheMissTokensWidget } from '../CacheMissTokens';
import { CacheMissesWidget } from '../CacheMisses';
import { LastCacheMissWidget } from '../LastCacheMiss';

type PromptCache = NonNullable<StatusJSON['prompt_cache']>;

// Three minutes after the docs' example miss
const NOW_SECONDS = 1738425410;

// The docs' example session: 2 misses in 14 requests, the last from 2 added tools
const DOCS_EXAMPLE: PromptCache = {
    warm: true,
    caching_observed: true,
    ttl: '1h',
    expires_at: 1738429200,
    requests: 14,
    misses: 2,
    expected_rebuilds: 1,
    hit_ratio: 0.91,
    cache_write_tokens: 352000,
    miss_recache_tokens: 310200,
    last_miss_at: 1738425230,
    last_miss_cause: { causes: ['tools_changed'], tools_added: 2, tools_removed: 0 },
    miss_causes: { tools_changed: 2 },
    recache_tokens_if_cold: 45000
};

const NO_MISSES: PromptCache = {
    requests: 6,
    misses: 0,
    miss_recache_tokens: 0,
    last_miss_at: null,
    last_miss_cause: null,
    recache_tokens_if_cold: 30000
};

const item = (type: string, extra: Partial<WidgetItem> = {}): WidgetItem => ({ id: type, type, ...extra });
const hideZero = (type: string): WidgetItem => item(type, { metadata: { hide: 'zero' } });
const withCache = (promptCache: PromptCache): RenderContext => ({ data: { prompt_cache: promptCache } });
const PREVIEW: RenderContext = { isPreview: true };
const NO_CACHE: RenderContext = { data: {} };

describe('Prompt cache widgets', () => {
    beforeEach(() => {
        vi.spyOn(Date, 'now').mockReturnValue(NOW_SECONDS * 1000);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('describes each widget in the Cache category', () => {
        const widgets = [new CacheMissesWidget(), new LastCacheMissWidget(), new CacheMissTokensWidget(), new CacheIfColdWidget()];

        expect(widgets.map(widget => widget.getDisplayName())).toEqual(['Cache Misses', 'Last Cache Miss', 'Cache Miss Tokens', 'Cache If Cold']);
        expect(widgets.map(widget => widget.getLabelPrefix())).toEqual(['Misses: ', 'Last miss: ', 'Miss recache: ', 'If cold: ']);
        for (const widget of widgets) {
            expect(widget.getCategory()).toBe('Cache');
            expect(widget.supportsRawValue()).toBe(true);
        }
    });

    it('registers each widget under its type', () => {
        expect(getWidget('cache-misses')).toBeInstanceOf(CacheMissesWidget);
        expect(getWidget('last-cache-miss')).toBeInstanceOf(LastCacheMissWidget);
        expect(getWidget('cache-miss-tokens')).toBeInstanceOf(CacheMissTokensWidget);
        expect(getWidget('cache-if-cold')).toBeInstanceOf(CacheIfColdWidget);
    });

    describe('Cache Misses', () => {
        const widget = new CacheMissesWidget();
        const render = (widgetItem: WidgetItem, context: RenderContext) => widget.render(widgetItem, context, DEFAULT_SETTINGS);

        it('shows the misses out of the session\'s requests', () => {
            expect(render(item('cache-misses'), withCache(DOCS_EXAMPLE))).toBe('Misses: 2/14');
            expect(render(item('cache-misses', { rawValue: true }), withCache(DOCS_EXAMPLE))).toBe('2/14');
        });

        it('shows zero misses unless hidden', () => {
            expect(render(item('cache-misses'), withCache(NO_MISSES))).toBe('Misses: 0/6');
            expect(render(hideZero('cache-misses'), withCache(NO_MISSES))).toBeNull();
            expect(render(hideZero('cache-misses'), withCache(DOCS_EXAMPLE))).toBe('Misses: 2/14');
        });

        it('shows the count alone when the request count is missing', () => {
            expect(render(item('cache-misses'), withCache({ misses: 2 }))).toBe('Misses: 2');
        });

        it('renders nothing without a miss count', () => {
            expect(render(item('cache-misses'), NO_CACHE)).toBeNull();
            expect(render(item('cache-misses'), withCache({ requests: 14 }))).toBeNull();
        });

        it('previews the docs\' example', () => {
            expect(render(item('cache-misses'), PREVIEW)).toBe('Misses: 2/14');
        });

        it('can hide while the session has no misses', () => {
            expect(widget.getHideableStates()).toEqual([{ key: 'zero', label: 'when there are no misses' }]);
        });
    });

    describe('Last Cache Miss', () => {
        const widget = new LastCacheMissWidget();
        const render = (widgetItem: WidgetItem, context: RenderContext) => widget.render(widgetItem, context, DEFAULT_SETTINGS);

        it('shows how long ago the last miss was and its likely cause', () => {
            expect(render(item('last-cache-miss'), withCache(DOCS_EXAMPLE))).toBe('Last miss: 3m ago, tools changed (+2)');
            expect(render(item('last-cache-miss', { rawValue: true }), withCache(DOCS_EXAMPLE))).toBe('3m ago, tools changed (+2)');
        });

        it('lists several causes', () => {
            const cache = { ...DOCS_EXAMPLE, last_miss_cause: { causes: ['system_prompt_changed', 'ttl_expired_5m'], system_char_delta: 120 } };

            expect(render(item('last-cache-miss'), withCache(cache))).toBe('Last miss: 3m ago, system prompt changed (+120 chars), 5m TTL expired');
        });

        it('says the cause is unknown when Claude Code identified none', () => {
            expect(render(item('last-cache-miss'), withCache({ ...DOCS_EXAMPLE, last_miss_cause: null }))).toBe('Last miss: 3m ago, cause unknown');
        });

        it('renders nothing before the first miss', () => {
            expect(render(item('last-cache-miss'), withCache(NO_MISSES))).toBeNull();
            expect(render(item('last-cache-miss'), NO_CACHE)).toBeNull();
        });

        it('previews the docs\' example', () => {
            expect(render(item('last-cache-miss'), PREVIEW)).toBe('Last miss: 3m ago, tools changed (+2)');
        });
    });

    describe('Cache Miss Tokens', () => {
        const widget = new CacheMissTokensWidget();
        const render = (widgetItem: WidgetItem, context: RenderContext) => widget.render(widgetItem, context, DEFAULT_SETTINGS);

        it('shows the tokens the misses wrote back to the cache', () => {
            expect(render(item('cache-miss-tokens'), withCache(DOCS_EXAMPLE))).toBe('Miss recache: 310.2k');
            expect(render(item('cache-miss-tokens', { rawValue: true }), withCache(DOCS_EXAMPLE))).toBe('310.2k');
        });

        it('applies the token number format', () => {
            expect(render(item('cache-miss-tokens', { numberFormat: { style: 'whole' } }), withCache(DOCS_EXAMPLE))).toBe('Miss recache: 310k');
        });

        it('shows zero unless hidden while the session has no misses', () => {
            expect(render(item('cache-miss-tokens'), withCache(NO_MISSES))).toBe('Miss recache: 0');
            expect(render(hideZero('cache-miss-tokens'), withCache(NO_MISSES))).toBeNull();
            expect(widget.getHideableStates()).toEqual([{ key: 'zero', label: 'when there are no misses' }]);
        });

        it('renders nothing without the token count', () => {
            expect(render(item('cache-miss-tokens'), NO_CACHE)).toBeNull();
            expect(render(item('cache-miss-tokens'), withCache({ misses: 2 }))).toBeNull();
        });

        it('previews the docs\' example', () => {
            expect(render(item('cache-miss-tokens'), PREVIEW)).toBe('Miss recache: 310.2k');
        });
    });

    describe('Cache If Cold', () => {
        const widget = new CacheIfColdWidget();
        const render = (widgetItem: WidgetItem, context: RenderContext) => widget.render(widgetItem, context, DEFAULT_SETTINGS);

        it('shows what the next request re-caches if the cache has gone cold', () => {
            expect(render(item('cache-if-cold'), withCache(DOCS_EXAMPLE))).toBe('If cold: 45.0k');
            expect(render(item('cache-if-cold', { rawValue: true }), withCache(DOCS_EXAMPLE))).toBe('45.0k');
            expect(render(item('cache-if-cold', { numberFormat: { style: 'whole' } }), withCache(DOCS_EXAMPLE))).toBe('If cold: 45k');
        });

        // Null right after a compaction, until the next request
        it('renders nothing while Claude Code has no figure', () => {
            expect(render(item('cache-if-cold'), withCache({ ...DOCS_EXAMPLE, recache_tokens_if_cold: null }))).toBeNull();
            expect(render(item('cache-if-cold'), NO_CACHE)).toBeNull();
        });

        it('previews the docs\' example', () => {
            expect(render(item('cache-if-cold'), PREVIEW)).toBe('If cold: 45.0k');
        });
    });
});

describe('Prompt cache widgets threshold colors', () => {
    it('Cache Miss Tokens reports the tokens misses wrote back', () => {
        const widget = new CacheMissTokensWidget();

        expect(widget.getNumericValue(withCache(DOCS_EXAMPLE), item('cache-miss-tokens'))).toBe(310200);
        expect(widget.getNumericValue(withCache(NO_MISSES), item('cache-miss-tokens'))).toBe(0);
        expect(widget.getNumericValue(PREVIEW, item('cache-miss-tokens'))).toBe(310200);
        expect(widget.getNumericValue(NO_CACHE, item('cache-miss-tokens'))).toBeNull();
        expect(widget.getThresholdPreset(item('cache-miss-tokens'))).toEqual([]);
    });

    it('Cache If Cold reports the tokens a cold cache would re-cache', () => {
        const widget = new CacheIfColdWidget();

        expect(widget.getNumericValue(withCache(DOCS_EXAMPLE), item('cache-if-cold'))).toBe(45000);
        expect(widget.getNumericValue(PREVIEW, item('cache-if-cold'))).toBe(45000);
        expect(widget.getNumericValue(NO_CACHE, item('cache-if-cold'))).toBeNull();
        expect(widget.getThresholdPreset(item('cache-if-cold'))).toEqual([]);
    });
});

describe('Cache Misses display modes', () => {
    const widget = new CacheMissesWidget();
    const UNEXPECTED = { missDisplay: 'unexpected' };
    const CAUSES = { missDisplay: 'causes' };
    const renderMode = (metadata: Record<string, string> | undefined, context: RenderContext): string | null => widget.render(item('cache-misses', metadata ? { metadata } : {}), context, DEFAULT_SETTINGS);
    const MANY_CAUSES: PromptCache = {
        requests: 40,
        misses: 9,
        expected_rebuilds: 2,
        miss_causes: { tools_changed: 1, ttl_expired_5m: 2, ttl_expired_1h: 1, system_prompt_changed: 3, likely_server_side: 1, model_switched: 1 }
    };

    it('cycles total, unexpected and causes, storing nothing for the default', () => {
        const base = item('cache-misses');
        const unexpected = widget.handleEditorAction('cycle-miss-display', base);
        const causes = widget.handleEditorAction('cycle-miss-display', unexpected ?? base);
        const total = widget.handleEditorAction('cycle-miss-display', causes ?? base);

        expect(unexpected?.metadata).toEqual(UNEXPECTED);
        expect(causes?.metadata).toEqual(CAUSES);
        expect(total?.metadata).toBeUndefined();
        expect(widget.handleEditorAction('unknown', base)).toBeNull();
        expect(widget.getCustomKeybinds().map(keybind => keybind.action)).toEqual(['cycle-miss-display']);
    });

    it('names the mode in the item list, nothing for the total', () => {
        expect(widget.getEditorDisplay(item('cache-misses')).modifierText).toBeUndefined();
        expect(widget.getEditorDisplay(item('cache-misses', { metadata: UNEXPECTED })).modifierText).toBe('(unexpected)');
        expect(widget.getEditorDisplay(item('cache-misses', { metadata: CAUSES })).modifierText).toBe('(causes)');
        expect(widget.getEditorDisplay(item('cache-misses', { metadata: { missDisplay: 'bogus' } })).modifierText).toBeUndefined();
    });

    it('counts the misses Claude Code did not expect, never below zero', () => {
        expect(renderMode(UNEXPECTED, withCache(DOCS_EXAMPLE))).toBe('Misses: 1/14');
        expect(renderMode(UNEXPECTED, withCache({ misses: 1, expected_rebuilds: 3 }))).toBe('Misses: 0');
    });

    it('shows the total in unexpected mode without expected rebuilds', () => {
        expect(renderMode(UNEXPECTED, withCache({ ...DOCS_EXAMPLE, expected_rebuilds: null }))).toBe('Misses: 2/14');
    });

    it('hides on zero by the figure the mode shows', () => {
        const allExpected = withCache({ requests: 10, misses: 2, expected_rebuilds: 2 });

        expect(renderMode({ missDisplay: 'unexpected', hide: 'zero' }, allExpected)).toBeNull();
        expect(renderMode({ hide: 'zero' }, allExpected)).toBe('Misses: 2/10');
    });

    it('lists the misses by cause, most first, then by name', () => {
        expect(renderMode(CAUSES, withCache(DOCS_EXAMPLE))).toBe('Misses: tools 2');
        expect(renderMode(CAUSES, withCache(MANY_CAUSES))).toBe('Misses: system 3 · ttl 3 · model switched 1 · server 1 · tools 1');
        expect(widget.render(item('cache-misses', { metadata: CAUSES, rawValue: true }), withCache(MANY_CAUSES), DEFAULT_SETTINGS))
            .toBe('system 3 · ttl 3 · model switched 1 · server 1 · tools 1');
    });

    it('shows the total in causes mode without causes', () => {
        expect(renderMode(CAUSES, withCache({ ...DOCS_EXAMPLE, miss_causes: null }))).toBe('Misses: 2/14');
        expect(renderMode(CAUSES, withCache({ ...DOCS_EXAMPLE, miss_causes: {} }))).toBe('Misses: 2/14');
        expect(renderMode(CAUSES, withCache({ ...DOCS_EXAMPLE, miss_causes: { tools_changed: 0 } }))).toBe('Misses: 2/14');
        expect(renderMode(CAUSES, withCache(NO_MISSES))).toBe('Misses: 0/6');
    });

    it('renders nothing without miss data in any mode', () => {
        expect(renderMode(UNEXPECTED, NO_CACHE)).toBeNull();
        expect(renderMode(CAUSES, NO_CACHE)).toBeNull();
    });

    it('previews each mode', () => {
        expect(renderMode(undefined, PREVIEW)).toBe('Misses: 2/14');
        expect(renderMode(UNEXPECTED, PREVIEW)).toBe('Misses: 1/14');
        expect(renderMode(CAUSES, PREVIEW)).toBe('Misses: tools 1 · ttl 1');
    });
});

describe('Cache Misses threshold colors', () => {
    const widget = new CacheMissesWidget();

    it('reports the number the mode shows, the total for causes', () => {
        expect(widget.getNumericValue(withCache(DOCS_EXAMPLE), item('cache-misses'))).toBe(2);
        expect(widget.getNumericValue(withCache(DOCS_EXAMPLE), item('cache-misses', { metadata: { missDisplay: 'unexpected' } }))).toBe(1);
        expect(widget.getNumericValue(withCache(DOCS_EXAMPLE), item('cache-misses', { metadata: { missDisplay: 'causes' } }))).toBe(2);
        expect(widget.getNumericValue(withCache({ misses: 4 }), item('cache-misses', { metadata: { missDisplay: 'unexpected' } }))).toBe(4);
        expect(widget.getNumericValue(PREVIEW, item('cache-misses'))).toBe(2);
    });

    it('reports nothing without miss data', () => {
        expect(widget.getNumericValue(NO_CACHE, item('cache-misses'))).toBeNull();
        expect(widget.getNumericValue(withCache({ requests: 3 }), item('cache-misses'))).toBeNull();
    });

    it('offers green to 3 misses, yellow from 4 and red from 7', () => {
        const stops = widget.getThresholdPreset(item('cache-misses'));

        expect(resolveThresholdColor(stops, 0, false)).toBe('green');
        expect(resolveThresholdColor(stops, 3, false)).toBe('green');
        expect(resolveThresholdColor(stops, 4, false)).toBe('yellow');
        expect(resolveThresholdColor(stops, 6, false)).toBe('yellow');
        expect(resolveThresholdColor(stops, 7, false)).toBe('red');
    });
});
