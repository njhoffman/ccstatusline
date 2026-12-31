import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    CustomKeybind,
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';

import { makeModifierText } from './shared/editor-display';
import { removeMetadataKeys } from './shared/metadata';
import { formatRawOrLabeledValue } from './shared/raw-or-labeled';

const LABEL = 'Model: ';
const PREVIEW_MODEL_NAME = 'Claude (1M context)';

// What becomes of a trailing parenthetical such as `(1M context)` in the
// model's name: dropped (the default), shortened to its size (`Opus 4.6 1M`),
// or kept as Claude Code sends it
const CONTEXT_SUFFIXES = ['strip', 'short', 'full'] as const;
type ContextSuffix = typeof CONTEXT_SUFFIXES[number];

const DEFAULT_CONTEXT_SUFFIX: ContextSuffix = 'strip';
const CONTEXT_SUFFIX_METADATA_KEY = 'contextSuffix';
const CYCLE_CONTEXT_SUFFIX_ACTION = 'cycle-context-suffix';

const CONTEXT_SUFFIX_MODIFIERS: Record<ContextSuffix, string | null> = {
    strip: null,
    short: 'short context suffix',
    full: 'full name'
};

const SUFFIX_PATTERN = /\s*\((.*)\)$/;

function getContextSuffix(item: WidgetItem): ContextSuffix {
    const value = item.metadata?.[CONTEXT_SUFFIX_METADATA_KEY];
    return (CONTEXT_SUFFIXES as readonly string[]).includes(value ?? '') ? (value as ContextSuffix) : DEFAULT_CONTEXT_SUFFIX;
}

// The default is stored as the absence of the key, so untouched items keep no metadata
function cycleContextSuffix(item: WidgetItem): WidgetItem {
    const current = getContextSuffix(item);
    const next = CONTEXT_SUFFIXES[(CONTEXT_SUFFIXES.indexOf(current) + 1) % CONTEXT_SUFFIXES.length] ?? DEFAULT_CONTEXT_SUFFIX;

    if (next === DEFAULT_CONTEXT_SUFFIX) {
        return removeMetadataKeys(item, [CONTEXT_SUFFIX_METADATA_KEY]);
    }

    return { ...item, metadata: { ...item.metadata, [CONTEXT_SUFFIX_METADATA_KEY]: next } };
}

/** The model's name with its trailing parenthetical dropped, shortened or kept. */
export function formatModelName(name: string, suffix: ContextSuffix): string {
    if (suffix === 'full') {
        return name;
    }

    const match = SUFFIX_PATTERN.exec(name);
    const stripped = name.replace(SUFFIX_PATTERN, '');
    if (suffix === 'strip' || !match) {
        return stripped;
    }

    // `1M context` reads `1M`; a parenthetical without the word keeps its text
    const short = (match[1] ?? '').replace(/\s*context$/i, '').trim();
    return short.length > 0 ? `${stripped} ${short}` : stripped;
}

export class ModelWidget implements Widget {
    getDefaultColor(): string { return 'cyan'; }
    getDescription(): string { return 'Displays the Claude model name (e.g., Opus 4.6)'; }
    getDetails(): string { return 'The model the session is using, by the name Claude Code shows. A context suffix such as (1M context) is dropped by default; the widget can show it short (Opus 4.6 1M) or keep the name whole.'; }
    getDisplayName(): string { return 'Model'; }
    getCategory(): string { return 'Core'; }
    getLabelPrefix(): string { return LABEL; }
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        const modifier = CONTEXT_SUFFIX_MODIFIERS[getContextSuffix(item)];
        return {
            displayText: this.getDisplayName(),
            modifierText: modifier ? makeModifierText([modifier]) : undefined
        };
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        if (action === CYCLE_CONTEXT_SUFFIX_ACTION) {
            return cycleContextSuffix(item);
        }
        return null;
    }

    getCustomKeybinds(): CustomKeybind[] {
        return [{ key: 's', label: 'context (s)uffix: strip/short/full', action: CYCLE_CONTEXT_SUFFIX_ACTION }];
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        if (context.isPreview) {
            return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatModelName(PREVIEW_MODEL_NAME, getContextSuffix(item)));
        }

        const model = context.data?.model;
        const modelDisplayName = typeof model === 'string'
            ? model
            : (model?.display_name ?? model?.id);

        if (modelDisplayName) {
            return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatModelName(modelDisplayName, getContextSuffix(item)));
        }
        return null;
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
}
