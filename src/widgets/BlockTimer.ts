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
import { resolveNumberFormat } from '../utils/number-format';
import {
    FIVE_HOUR_BLOCK_MS,
    USAGE_WINDOW_RESET_MESSAGE,
    formatUsageDuration,
    resolveUsageWindowWithFallback
} from '../utils/usage';

import { isHidden } from './shared/hideable';
import { formatRawOrLabeledValue } from './shared/raw-or-labeled';
import {
    cycleUsageDisplayMode,
    formatUsageBar,
    getUsageDisplayMode,
    getUsageDisplayModifierText,
    getUsageTimerCustomKeybinds,
    isUsageCompact,
    isUsageInverted,
    isUsageProgressMode,
    isUsageSliderMode,
    toggleUsageCompact,
    toggleUsageInverted,
    usesUsageBar
} from './shared/usage-display';

const LABEL = 'Block: ';
const BAR_LABEL = 'Block ';

const NO_DATA_HIDEABLE_STATE: HideableState = { key: 'no-data', label: 'when there is no active block' };

const MINUTE_MS = 60 * 1000;
// The preview's sample: 3hr 45m into the block, the bars at 73.9% elapsed
// (26.1% remaining)
const PREVIEW_ELAPSED_MS = 225 * MINUTE_MS;
const PREVIEW_ELAPSED_PERCENT = 73.9;
const PREVIEW_REMAINING_PERCENT = 26.1;

interface BlockReading {
    // The share the bars fill: elapsed, or remaining when inverted
    barPercent: number;
    elapsedMs: number;
    remainingMs: number;
}

// The preview's sample in preview, null without an active block
function readBlock(item: WidgetItem, context: RenderContext): BlockReading | null {
    const inverted = isUsageInverted(item);
    if (context.isPreview) {
        return {
            barPercent: inverted ? PREVIEW_REMAINING_PERCENT : PREVIEW_ELAPSED_PERCENT,
            elapsedMs: PREVIEW_ELAPSED_MS,
            remainingMs: FIVE_HOUR_BLOCK_MS - PREVIEW_ELAPSED_MS
        };
    }

    const window = resolveUsageWindowWithFallback(context.usageData ?? {}, context.blockMetrics);
    if (!window) {
        return null;
    }
    return {
        barPercent: inverted ? window.remainingPercent : window.elapsedPercent,
        elapsedMs: window.elapsedMs,
        remainingMs: window.remainingMs
    };
}

export class BlockTimerWidget implements Widget {
    getDefaultColor(): string { return 'yellow'; }
    getDescription(): string { return 'Shows current 5hr block elapsed time or progress'; }
    getDetails(): string { return 'How far you are into the current 5-hour usage block, as elapsed time or a progress bar. Compare it with Block Usage: if usage is ahead of the time elapsed, you will hit the limit before the block resets.'; }
    getDisplayName(): string { return 'Block Timer'; }
    getCategory(): string { return 'Usage'; }
    getLabelPrefix(item: WidgetItem): string {
        const displayMode = getUsageDisplayMode(item);
        return isUsageProgressMode(displayMode) || isUsageSliderMode(displayMode) ? BAR_LABEL : LABEL;
    }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return {
            displayText: this.getDisplayName(),
            modifierText: getUsageDisplayModifierText(item, { includeCompact: true })
        };
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        if (action === 'toggle-progress') {
            return cycleUsageDisplayMode(item, ['compact'], true);
        }

        if (action === 'toggle-invert') {
            return toggleUsageInverted(item);
        }

        if (action === 'toggle-compact') {
            return toggleUsageCompact(item);
        }

        return null;
    }

    // The bar modes' percentage (elapsed, or remaining when inverted), else the
    // elapsed minutes; 0 without an active block, as the widget then shows
    getNumericValue(context: RenderContext, item: WidgetItem): number | null {
        const reading = readBlock(item, context);
        if (usesUsageBar(item)) {
            return reading?.barPercent ?? 0;
        }
        return reading ? Math.floor(reading.elapsedMs / MINUTE_MS) : 0;
    }

    getThresholdPreset(_item: WidgetItem): ThresholdStop[] {
        return [];
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const compact = isUsageCompact(item);
        const format = resolveNumberFormat('percent', item, settings);
        const reading = readBlock(item, context);

        if (!reading) {
            if (isHidden(item, NO_DATA_HIDEABLE_STATE.key)) {
                return null;
            }
            const bar = formatUsageBar(item, 0, format, { item, settings, context });
            if (bar !== null) {
                return formatRawOrLabeledValue(item, this.getLabelPrefix(item), bar);
            }

            return formatRawOrLabeledValue(item, this.getLabelPrefix(item), compact ? '0h' : '0hr 0m');
        }

        // The window's reset has passed: say so, rather than a run-out timer
        if (reading.remainingMs <= 0) {
            return formatRawOrLabeledValue(item, this.getLabelPrefix(item), USAGE_WINDOW_RESET_MESSAGE);
        }

        const bar = formatUsageBar(item, reading.barPercent, format, { item, settings, context });
        if (bar !== null) {
            return formatRawOrLabeledValue(item, this.getLabelPrefix(item), bar);
        }

        const elapsedTime = formatUsageDuration(reading.elapsedMs, compact);
        return formatRawOrLabeledValue(item, this.getLabelPrefix(item), elapsedTime);
    }

    getCustomKeybinds(item?: WidgetItem): CustomKeybind[] {
        return getUsageTimerCustomKeybinds(item);
    }

    getHideableStates(): HideableState[] {
        return [NO_DATA_HIDEABLE_STATE];
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
    hasProgressBar(): boolean { return true; }
    // Bars color their gradient and shimmer cells themselves
    colorsOnlyItsRuns(item: WidgetItem): boolean { return usesUsageBar(item); }
    supportsNumberFormat(): boolean { return true; }
}
