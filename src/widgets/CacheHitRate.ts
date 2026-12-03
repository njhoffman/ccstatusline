import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    CustomKeybind,
    HideableState,
    ThresholdStop,
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';
import {
    formatPercent,
    resolveNumberFormat
} from '../utils/number-format';
import { HIT_RATE_PRESET } from '../utils/threshold-colors';

import {
    getCacheHitRate,
    getCacheTokens
} from './shared/cache-metrics';
import {
    CACHE_EMPTY_HIDEABLE_STATE,
    getCacheKeybinds,
    getCacheModifierText,
    handleCacheOptionsAction,
    isCacheSessionScope
} from './shared/cache-scope';
import { isHidden } from './shared/hideable';
import { formatRawOrLabeledValue } from './shared/raw-or-labeled';

const LABEL = 'Cache Hit: ';
const PREVIEW_HIT_RATE = 87;

// The hit rate shown, as 0-100 (0 when nothing went through the cache), or
// null without cache data; the preview's sample in preview
function getHitRatePercent(item: WidgetItem, context: RenderContext): number | null {
    if (context.isPreview) {
        return PREVIEW_HIT_RATE;
    }
    const tokens = getCacheTokens(context, isCacheSessionScope(item));
    if (!tokens) {
        return null;
    }
    return getCacheHitRate(tokens) ?? 0;
}

export class CacheHitRateWidget implements Widget {
    getDefaultColor(): string { return 'green'; }
    getDescription(): string { return 'Shows prompt cache hit rate (cache reads vs cache writes)'; }
    getDetails(): string { return 'Of the input that went through the prompt cache, the share read from it rather than written to it, for the last turn or the whole session. Higher is cheaper: reads cost about a tenth of normal input while writes cost more than normal input. A sudden drop usually means the cache expired or early context changed.'; }
    getDisplayName(): string { return 'Cache Hit Rate'; }
    getCategory(): string { return 'Cache'; }
    getLabelPrefix(): string { return LABEL; }
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return { displayText: this.getDisplayName(), modifierText: getCacheModifierText(item) };
    }

    getHideableStates(): HideableState[] {
        return [CACHE_EMPTY_HIDEABLE_STATE];
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        return handleCacheOptionsAction(action, item);
    }

    getNumericValue(context: RenderContext, item: WidgetItem): number | null {
        return getHitRatePercent(item, context);
    }

    getThresholdPreset(_item: WidgetItem): ThresholdStop[] {
        return HIT_RATE_PRESET;
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const format = resolveNumberFormat('percent', item, settings);
        const hitRate = getHitRatePercent(item, context);
        const hideWhenEmpty = !context.isPreview && isHidden(item, CACHE_EMPTY_HIDEABLE_STATE.key);
        if (hitRate === null) {
            return hideWhenEmpty ? null : formatRawOrLabeledValue(item, this.getLabelPrefix(), 'n/a');
        }

        if (hitRate === 0 && hideWhenEmpty) {
            return null;
        }

        return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatPercent(hitRate, format));
    }

    getCustomKeybinds(item?: WidgetItem): CustomKeybind[] {
        return getCacheKeybinds();
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
    supportsNumberFormat(): boolean { return true; }
}
