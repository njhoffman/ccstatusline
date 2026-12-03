import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    HideableState,
    ThresholdStop,
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';
import { formatTokens } from '../utils/format-tokens';
import { resolveNumberFormat } from '../utils/number-format';

import { isHidden } from './shared/hideable';
import {
    NO_MISSES_HIDEABLE_STATE,
    getPromptCache,
    hasNoMisses
} from './shared/prompt-cache';
import { formatRawOrLabeledValue } from './shared/raw-or-labeled';

const LABEL = 'Miss recache: ';

export class CacheMissTokensWidget implements Widget {
    getDefaultColor(): string { return 'yellow'; }
    getDescription(): string { return 'Shows the tokens this session\'s prompt cache misses wrote back to the cache'; }
    getDetails(): string { return 'The size of what cache misses have cost this session, in tokens written back to the cache. Cache Misses counts the events; this shows how much each of them added up to, which is what drives the extra cost.'; }
    getDisplayName(): string { return 'Cache Miss Tokens'; }
    getCategory(): string { return 'Cache'; }
    getLabelPrefix(): string { return LABEL; }
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return { displayText: this.getDisplayName() };
    }

    getHideableStates(): HideableState[] {
        return [NO_MISSES_HIDEABLE_STATE];
    }

    // The tokens shown; the preview's sample comes from getPromptCache
    getNumericValue(context: RenderContext, _item: WidgetItem): number | null {
        const tokens = getPromptCache(context)?.miss_recache_tokens;
        return typeof tokens === 'number' ? tokens : null;
    }

    getThresholdPreset(_item: WidgetItem): ThresholdStop[] {
        return [];
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const cache = getPromptCache(context);
        const tokens = this.getNumericValue(context, item);
        if (!cache || tokens === null) {
            return null;
        }

        if (hasNoMisses(cache) && isHidden(item, NO_MISSES_HIDEABLE_STATE.key)) {
            return null;
        }

        const value = formatTokens(tokens, resolveNumberFormat('token', item, settings));
        return formatRawOrLabeledValue(item, LABEL, value);
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
    supportsNumberFormat(): boolean { return true; }
}
