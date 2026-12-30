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

import { makeModifierText } from './shared/editor-display';
import { isHidden } from './shared/hideable';
import { removeMetadataKeys } from './shared/metadata';
import {
    NO_MISSES_HIDEABLE_STATE,
    getPromptCache,
    type PromptCache
} from './shared/prompt-cache';
import { formatRawOrLabeledValue } from './shared/raw-or-labeled';

const LABEL = 'Misses: ';

// What the widget counts: every miss (the default), the misses Claude Code
// didn't expect (all of them minus prompt_cache.expected_rebuilds), or the
// misses by cause from prompt_cache.miss_causes. A mode whose field the
// payload lacks shows the total.
const DISPLAY_MODES = ['total', 'unexpected', 'causes'] as const;
type DisplayMode = typeof DISPLAY_MODES[number];

const DEFAULT_DISPLAY_MODE: DisplayMode = 'total';
const DISPLAY_METADATA_KEY = 'missDisplay';
const CYCLE_DISPLAY_ACTION = 'cycle-miss-display';

// Opt-in per item through the threshold editor: up to 3 misses keep green,
// then yellow, and red past 6
const CACHE_MISSES_PRESET: ThresholdStop[] = [
    { value: 0, color: 'green' },
    { value: 4, color: 'yellow' },
    { value: 7, color: 'red' }
];

const CAUSES_SEPARATOR = ' · ';

function getDisplayMode(item: WidgetItem): DisplayMode {
    const value = item.metadata?.[DISPLAY_METADATA_KEY];
    return (DISPLAY_MODES as readonly string[]).includes(value ?? '') ? (value as DisplayMode) : DEFAULT_DISPLAY_MODE;
}

// The default is stored as the absence of the key, so untouched items keep no metadata
function cycleDisplayMode(item: WidgetItem): WidgetItem {
    const current = getDisplayMode(item);
    const next = DISPLAY_MODES[(DISPLAY_MODES.indexOf(current) + 1) % DISPLAY_MODES.length] ?? DEFAULT_DISPLAY_MODE;

    if (next === DEFAULT_DISPLAY_MODE) {
        return removeMetadataKeys(item, [DISPLAY_METADATA_KEY]);
    }

    return { ...item, metadata: { ...item.metadata, [DISPLAY_METADATA_KEY]: next } };
}

// A cause's short name: tools_changed reads tools, both TTL expiries ttl
function getCauseLabel(name: string): string {
    if (name === 'tools_changed') {
        return 'tools';
    }
    if (name === 'system_prompt_changed') {
        return 'system';
    }
    if (name.startsWith('ttl_expired')) {
        return 'ttl';
    }
    if (name === 'likely_server_side') {
        return 'server';
    }
    // Any cause a later Claude Code adds
    return name.replace(/_/g, ' ');
}

/**
 * The misses by cause, most first and then by name, e.g. `ttl 3 · tools 1`;
 * null when the payload names no cause with a miss
 */
export function formatMissCauses(causes: PromptCache['miss_causes']): string | null {
    if (!causes) {
        return null;
    }

    const counts = new Map<string, number>();
    for (const [name, count] of Object.entries(causes)) {
        if (Number.isFinite(count) && count > 0) {
            const label = getCauseLabel(name);
            counts.set(label, (counts.get(label) ?? 0) + count);
        }
    }

    if (counts.size === 0) {
        return null;
    }

    return [...counts.entries()]
        .sort(([nameA, countA], [nameB, countB]) => countB - countA || nameA.localeCompare(nameB))
        .map(([label, count]) => `${label} ${count}`)
        .join(CAUSES_SEPARATOR);
}

// The count the mode's main figure shows: the unexpected misses in that mode
// when Claude Code reports its expected rebuilds, else every miss
function getShownMisses(cache: PromptCache & { misses: number }, mode: DisplayMode): number {
    if (mode === 'unexpected' && typeof cache.expected_rebuilds === 'number') {
        return Math.max(0, cache.misses - cache.expected_rebuilds);
    }
    return cache.misses;
}

function hasMisses(cache: PromptCache | null): cache is PromptCache & { misses: number } {
    return typeof cache?.misses === 'number';
}

export class CacheMissesWidget implements Widget {
    getDefaultColor(): string { return 'yellow'; }
    getDescription(): string { return 'Shows prompt cache misses out of the session\'s requests, as Claude Code reports them'; }
    getDetails(): string { return 'How many requests this session missed the prompt cache instead of reusing it. Each miss means context was written to the cache again, which costs more and uses up limits faster than a cache read, so a rising count is worth a look. It can count only the misses Claude Code did not expect, or list the misses by cause (ttl 3 · tools 1).'; }
    getDisplayName(): string { return 'Cache Misses'; }
    getCategory(): string { return 'Cache'; }
    getLabelPrefix(): string { return LABEL; }
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        const mode = getDisplayMode(item);
        return {
            displayText: this.getDisplayName(),
            modifierText: mode === DEFAULT_DISPLAY_MODE ? undefined : makeModifierText([mode])
        };
    }

    getHideableStates(): HideableState[] {
        return [NO_MISSES_HIDEABLE_STATE];
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        if (action === CYCLE_DISPLAY_ACTION) {
            return cycleDisplayMode(item);
        }
        return null;
    }

    getCustomKeybinds(): CustomKeybind[] {
        return [{ key: 'd', label: '(d)isplay: total/unexpected/causes', action: CYCLE_DISPLAY_ACTION }];
    }

    // The number the mode's main figure shows (the total for causes); null
    // without miss data
    getNumericValue(context: RenderContext, item: WidgetItem): number | null {
        const cache = getPromptCache(context);
        return hasMisses(cache) ? getShownMisses(cache, getDisplayMode(item)) : null;
    }

    getThresholdPreset(_item: WidgetItem): ThresholdStop[] {
        return CACHE_MISSES_PRESET;
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const cache = getPromptCache(context);
        if (!hasMisses(cache)) {
            return null;
        }

        const mode = getDisplayMode(item);
        const shown = getShownMisses(cache, mode);
        if (shown === 0 && isHidden(item, NO_MISSES_HIDEABLE_STATE.key)) {
            return null;
        }

        if (mode === 'causes') {
            const causes = formatMissCauses(cache.miss_causes);
            if (causes !== null) {
                return formatRawOrLabeledValue(item, LABEL, causes);
            }
        }

        const value = typeof cache.requests === 'number' ? `${shown}/${cache.requests}` : `${shown}`;
        return formatRawOrLabeledValue(item, LABEL, value);
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
}
