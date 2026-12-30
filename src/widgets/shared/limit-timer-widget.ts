import type { RenderContext } from '../../types/RenderContext';
import type { Settings } from '../../types/Settings';
import type {
    CustomKeybind,
    ThresholdStop,
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../../types/Widget';
import { formatUsageDuration } from '../../utils/usage';

import { formatRawOrLabeledValue } from './raw-or-labeled';
import {
    getUsageCompactKeybind,
    getUsageTextModifierText,
    isUsageCompact,
    toggleUsageCompact
} from './usage-display';

// Rounded down like the reset timers, but never "0m": the limit hasn't been hit yet.
const MINUTE_MS = 60 * 1000;
const MIN_SHOWN_MS = MINUTE_MS;

// Minutes until the limit: red under 30, yellow under 60, green from an hour
export const LIMIT_TIMER_PRESET: ThresholdStop[] = [
    { value: 0, color: 'red' },
    { value: 30, color: 'yellow' },
    { value: 60, color: 'green' }
];

// The limit timers show how long until a usage window's limit at the current
// pace, and nothing when the pace reaches it only after the reset. They differ
// in the window, how its pace is measured, the label and the preview sample.
export abstract class LimitTimerWidget implements Widget {
    abstract getDescription(): string;
    abstract getDisplayName(): string;

    protected abstract readonly label: string;
    // The TUI preview's sample, in milliseconds
    protected abstract readonly previewLimitInMs: number;
    // Milliseconds until the limit, or null when it comes after the reset or
    // there's nothing to measure
    protected abstract getLimitInMs(context: RenderContext): number | null;

    getDefaultColor(): string { return 'red'; }
    getCategory(): string { return 'Usage'; }
    getLabelPrefix(): string { return this.label; }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return {
            displayText: this.getDisplayName(),
            modifierText: getUsageTextModifierText(item, { includeCompact: true })
        };
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        return action === 'toggle-compact' ? toggleUsageCompact(item) : null;
    }

    // The minutes shown, rounded down and never under 1 like the text; null
    // while the widget shows nothing
    getNumericValue(context: RenderContext, _item: WidgetItem): number | null {
        const limitInMs = context.isPreview ? this.previewLimitInMs : this.getLimitInMs(context);
        return limitInMs === null ? null : Math.floor(Math.max(MIN_SHOWN_MS, limitInMs) / MINUTE_MS);
    }

    getThresholdPreset(_item: WidgetItem): ThresholdStop[] {
        return LIMIT_TIMER_PRESET;
    }

    render(item: WidgetItem, context: RenderContext, _settings: Settings): string | null {
        const compact = isUsageCompact(item);
        if (context.isPreview) {
            return formatRawOrLabeledValue(item, this.label, formatUsageDuration(this.previewLimitInMs, compact));
        }

        const limitInMs = this.getLimitInMs(context);
        if (limitInMs === null) {
            return null;
        }

        return formatRawOrLabeledValue(item, this.label, formatUsageDuration(Math.max(MIN_SHOWN_MS, limitInMs), compact));
    }

    getCustomKeybinds(): CustomKeybind[] {
        return [getUsageCompactKeybind()];
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(_item: WidgetItem): boolean { return true; }
}
