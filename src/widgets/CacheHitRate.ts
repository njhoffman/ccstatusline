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
import { makeModifierText } from './shared/editor-display';
import { isHidden } from './shared/hideable';
import {
    isMetadataFlagEnabled,
    removeMetadataKeys
} from './shared/metadata';
import { formatRawOrLabeledValue } from './shared/raw-or-labeled';

const LABEL = 'Cache Hit: ';
const PREVIEW_HIT_RATE = 87;

// Session scope reads Claude Code's own prompt_cache.hit_ratio when the payload
// has it: no transcript scan, and right on a resumed session, whose earlier
// requests the transcript may not hold. This flag keeps the transcript totals.
const TRANSCRIPT_SOURCE_METADATA_KEY = 'cacheSourceTranscript';
const TOGGLE_SOURCE_ACTION = 'toggle-cache-hit-source';
const SOURCE_KEYBIND: CustomKeybind = { key: 's', label: '(s)ource: reported/transcript', action: TOGGLE_SOURCE_ACTION };

function isTranscriptSourceForced(item: WidgetItem): boolean {
    return isMetadataFlagEnabled(item, TRANSCRIPT_SOURCE_METADATA_KEY);
}

// Off is the absence of the key, so an item left at its defaults stores nothing
function toggleTranscriptSource(item: WidgetItem): WidgetItem {
    if (isTranscriptSourceForced(item)) {
        return removeMetadataKeys(item, [TRANSCRIPT_SOURCE_METADATA_KEY]);
    }
    return { ...item, metadata: { ...item.metadata, [TRANSCRIPT_SOURCE_METADATA_KEY]: 'true' } };
}

// prompt_cache.hit_ratio as 0-100: Claude Code sends a 0-1 ratio
function getReportedHitRatePercent(context: RenderContext): number | null {
    const ratio = context.data?.prompt_cache?.hit_ratio;
    if (typeof ratio !== 'number' || !Number.isFinite(ratio)) {
        return null;
    }
    return Math.min(100, Math.max(0, ratio * 100));
}

// The hit rate shown, as 0-100 (0 when nothing went through the cache), or
// null without cache data; the preview's sample in preview
function getHitRatePercent(item: WidgetItem, context: RenderContext): number | null {
    if (context.isPreview) {
        return PREVIEW_HIT_RATE;
    }
    const sessionScope = isCacheSessionScope(item);
    if (sessionScope && !isTranscriptSourceForced(item)) {
        const reported = getReportedHitRatePercent(context);
        if (reported !== null) {
            return reported;
        }
    }
    const tokens = getCacheTokens(context, sessionScope);
    if (!tokens) {
        return null;
    }
    return getCacheHitRate(tokens) ?? 0;
}

export class CacheHitRateWidget implements Widget {
    getDefaultColor(): string { return 'green'; }
    getDescription(): string { return 'Shows prompt cache hit rate (cache reads vs cache writes)'; }
    getDetails(): string { return 'Of the input that went through the prompt cache, the share read from it rather than written to it, for the last turn or the whole session. Higher is cheaper: reads cost about a tenth of normal input while writes cost more than normal input. A sudden drop usually means the cache expired or early context changed. The session figure is the one Claude Code reports when it sends one (2.1.251 or later), which also counts a resumed session\'s earlier requests; otherwise, or with the transcript source chosen, it is added up from the transcript.'; }
    getDisplayName(): string { return 'Cache Hit Rate'; }
    getCategory(): string { return 'Cache'; }
    getLabelPrefix(): string { return LABEL; }
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        const sessionModifier = getCacheModifierText(item);
        if (!isCacheSessionScope(item) || !isTranscriptSourceForced(item)) {
            return { displayText: this.getDisplayName(), modifierText: sessionModifier };
        }
        return { displayText: this.getDisplayName(), modifierText: makeModifierText(['session', 'transcript']) };
    }

    getHideableStates(): HideableState[] {
        return [CACHE_EMPTY_HIDEABLE_STATE];
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        if (action === TOGGLE_SOURCE_ACTION) {
            return toggleTranscriptSource(item);
        }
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

    // The source only applies to the session scope: the turn scope reads the
    // payload's current_usage either way
    getCustomKeybinds(item?: WidgetItem): CustomKeybind[] {
        if (item && isCacheSessionScope(item)) {
            return [...getCacheKeybinds(), SOURCE_KEYBIND];
        }
        return getCacheKeybinds();
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
    supportsNumberFormat(): boolean { return true; }
}
