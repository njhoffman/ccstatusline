import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    CustomKeybind,
    ThresholdStop,
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';
import { getContextWindowMetrics } from '../utils/context-window';
import { formatTokens } from '../utils/format-tokens';
import {
    getContextConfig,
    getModelContextIdentifier
} from '../utils/model-context';
import {
    formatPercent,
    resolveNumberFormat
} from '../utils/number-format';
import { getPercentPreset } from '../utils/threshold-colors';

import { formatRawOrLabeledValue } from './shared/raw-or-labeled';
import {
    renderStyledBar,
    type BarEnvironment
} from './shared/styled-bar';

const LABEL = 'Context: ';
// The preview's sample: 50k of a 200k window
const PREVIEW_USAGE: ContextUsage = { used: 50000, total: 200000, percent: 25 };

type DisplayMode = 'progress' | 'progress-short' | 'slider' | 'line';
type LabelMode = 'full' | 'percent' | 'tokens' | 'none';

// Tokens in context, the window's size, and the used share of it (0-100)
interface ContextUsage {
    used: number;
    total: number;
    percent: number;
}

const LABEL_MODE_TEXT: Record<Exclude<LabelMode, 'full'>, string> = {
    percent: 'percent label',
    tokens: 'tokens label',
    none: 'no label'
};

function getDisplayMode(item: WidgetItem): DisplayMode {
    const mode = item.metadata?.display;
    if (mode === 'progress' || mode === 'slider' || mode === 'line') {
        return mode;
    }
    // Legacy 'slider-only' is a slider with no label (see getLabelMode)
    if (mode === 'slider-only') {
        return 'slider';
    }
    return 'progress-short';
}

function getLabelMode(item: WidgetItem): LabelMode {
    const labels = item.metadata?.labels;
    if (labels === 'percent' || labels === 'tokens' || labels === 'none') {
        return labels;
    }
    if (item.metadata?.display === 'slider-only') {
        return 'none';
    }
    return 'full';
}

function formatBarLabel(bar: string, mode: LabelMode, usedDisplay: string, totalDisplay: string, percentDisplay: string): string {
    switch (mode) {
        case 'percent':
            return `${bar} ${percentDisplay}`;
        case 'tokens':
            return `${bar} ${usedDisplay}/${totalDisplay}`;
        case 'none':
            return bar;
        default:
            return `${bar} ${usedDisplay}/${totalDisplay} (${percentDisplay})`;
    }
}

// Normalize legacy 'slider-only' into display + labels before changing either
function normalizeMetadata(item: WidgetItem): Record<string, string> {
    const metadata = { ...(item.metadata ?? {}) };
    if (metadata.display === 'slider-only') {
        metadata.display = 'slider';
        if (!('labels' in metadata)) {
            metadata.labels = 'none';
        }
    }
    return metadata;
}

function makeBar(mode: DisplayMode, percent: number, env: BarEnvironment): string {
    switch (mode) {
        case 'slider':
            return renderStyledBar(percent, env, { width: 10, modeStyle: 'shaded' });
        case 'line':
            return renderStyledBar(percent, env, { width: 16, modeStyle: 'line' });
        default:
            return `[${renderStyledBar(percent, env, { width: mode === 'progress' ? 32 : 16, modeStyle: 'block' })}]`;
    }
}

// The bar's reading: the preview's sample in preview, null without a context
// length or window size
function getContextUsage(context: RenderContext): ContextUsage | null {
    if (context.isPreview) {
        return PREVIEW_USAGE;
    }

    const contextWindowMetrics = getContextWindowMetrics(context.data);

    const modelIdentifier = getModelContextIdentifier(context.data?.model);
    const total = getContextConfig(modelIdentifier, contextWindowMetrics.windowSize).maxTokens;
    let used = contextWindowMetrics.contextLengthTokens;

    if (used === null && context.tokenMetrics) {
        used = context.tokenMetrics.contextLength;
    }

    if (used === null || total <= 0) {
        return null;
    }

    const percent = (used / total) * 100;
    return { used, total, percent: Math.max(0, Math.min(100, percent)) };
}

export class ContextBarWidget implements Widget {
    getDefaultColor(): string { return 'blue'; }
    getDescription(): string { return 'Shows context usage as a progress bar'; }
    getDetails(): string { return 'Context length against the full window as a bar, with tokens used, window size and percentage. A quick read on how much room is left before Claude Code has to compact the conversation.'; }
    getDisplayName(): string { return 'Context Bar'; }
    getCategory(): string { return 'Context'; }
    getLabelPrefix(): string { return LABEL; }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        const mode = getDisplayMode(item);
        const modifiers: string[] = [];

        if (mode === 'progress-short') {
            modifiers.push('medium bar');
        } else if (mode === 'slider') {
            modifiers.push('short bar');
        } else if (mode === 'line') {
            modifiers.push('line bar');
        }

        const labelMode = getLabelMode(item);
        if (labelMode !== 'full') {
            modifiers.push(LABEL_MODE_TEXT[labelMode]);
        }

        return {
            displayText: this.getDisplayName(),
            modifierText: modifiers.length > 0 ? `(${modifiers.join(', ')})` : undefined
        };
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        if (action === 'toggle-progress') {
            const currentMode = getDisplayMode(item);
            const nextMode: DisplayMode = currentMode === 'progress-short'
                ? 'progress'
                : currentMode === 'progress'
                    ? 'slider'
                    : currentMode === 'slider'
                        ? 'line'
                        : 'progress-short';

            return {
                ...item,
                metadata: {
                    ...normalizeMetadata(item),
                    display: nextMode
                }
            };
        }

        if (action === 'cycle-labels') {
            const currentLabels = getLabelMode(item);
            const nextLabels: LabelMode = currentLabels === 'full'
                ? 'percent'
                : currentLabels === 'percent'
                    ? 'tokens'
                    : currentLabels === 'tokens'
                        ? 'none'
                        : 'full';

            const metadata = normalizeMetadata(item);
            if (nextLabels === 'full') {
                delete metadata.labels;
            } else {
                metadata.labels = nextLabels;
            }

            return {
                ...item,
                metadata: Object.keys(metadata).length > 0 ? metadata : undefined
            };
        }

        return null;
    }

    // The used percentage the bar fills to, whichever labels it shows; the
    // bar only counts used, so there is no remaining flip
    getNumericValue(context: RenderContext, _item: WidgetItem): number | null {
        return getContextUsage(context)?.percent ?? null;
    }

    getThresholdPreset(_item: WidgetItem): ThresholdStop[] {
        return getPercentPreset(false);
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const usage = getContextUsage(context);
        if (usage === null) {
            return null;
        }

        const tokenFormat = resolveNumberFormat('token', item, settings);
        const percentFormat = resolveNumberFormat('percent', item, settings);
        const usedDisplay = formatTokens(usage.used, tokenFormat, 0);
        const totalDisplay = formatTokens(usage.total, tokenFormat, 0);
        const percentDisplay = formatPercent(usage.percent, percentFormat, 0);

        const bar = makeBar(getDisplayMode(item), usage.percent, { item, settings, context });
        const display = formatBarLabel(bar, getLabelMode(item), usedDisplay, totalDisplay, percentDisplay);

        return formatRawOrLabeledValue(item, this.getLabelPrefix(), display);
    }

    getCustomKeybinds(): CustomKeybind[] {
        return [
            { key: 'p', label: '(p)rogress toggle', action: 'toggle-progress' },
            { key: 'l', label: '(l)abels', action: 'cycle-labels' }
        ];
    }

    supportsRawValue(): boolean { return true; }

    supportsColors(item: WidgetItem): boolean { return true; }
    hasProgressBar(): boolean { return true; }
    // The bar colors its gradient and shimmer cells itself
    colorsOnlyItsRuns(_item: WidgetItem): boolean { return true; }
    supportsNumberFormat(): boolean { return true; }
}
