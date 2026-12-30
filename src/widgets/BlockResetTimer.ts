import type React from 'react';

import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    CustomKeybind,
    HideableState,
    ThresholdStop,
    Widget,
    WidgetEditorDisplay,
    WidgetEditorProps,
    WidgetItem
} from '../types/Widget';
import { resolveNumberFormat } from '../utils/number-format';
import {
    USAGE_WINDOW_RESET_MESSAGE,
    formatUsageDuration,
    formatUsageResetAt,
    getUsageErrorMessage,
    getUsageWindowFromResetAt,
    resolveUsageWindowWithFallback
} from '../utils/usage';

import { isHidden } from './shared/hideable';
import {
    LOCALE_EDITOR_ACTION,
    renderUsageLocaleEditor
} from './shared/locale-editor';
import { formatRawOrLabeledValue } from './shared/raw-or-labeled';
import {
    TIMEZONE_EDITOR_ACTION,
    renderUsageTimezoneEditor
} from './shared/timezone-editor';
import {
    SESSION_UNDER_LIMIT_HIDEABLE_STATE,
    USAGE_NO_DATA_HIDEABLE_STATE,
    cycleUsageDisplayMode,
    formatUsageBar,
    getUsageDisplayMode,
    getUsageDisplayModifierText,
    getUsageLocale,
    getUsageTimerCustomKeybinds,
    getUsageTimezone,
    isAtSessionLimit,
    isUsage12HourClock,
    isUsageCompact,
    isUsageDateMode,
    isUsageInverted,
    isUsageProgressMode,
    isUsageSliderMode,
    toggleUsageCompact,
    toggleUsageDateMode,
    toggleUsageHourFormat,
    toggleUsageInverted,
    usesUsageBar
} from './shared/usage-display';

const LABEL = 'Reset: ';
const BAR_LABEL = 'Reset ';

const BLOCK_RESET_PREVIEW_AT = '2026-03-12T08:30:00.000Z';
const USAGE_TIMER_LOADING_MESSAGE = '[Loading]';
const ESTIMATED_HIDEABLE_STATE: HideableState = {
    key: 'estimated',
    label: 'when the reset time is estimated from transcripts'
};

const MINUTE_MS = 60 * 1000;
// The preview's sample: 4hr 30m left, the bars at 10% elapsed
const PREVIEW_REMAINING_MS = 270 * MINUTE_MS;
const PREVIEW_ELAPSED_PERCENT = 10;

interface ResetReading {
    // The share the bars fill: elapsed, or remaining when inverted
    barPercent: number;
    remainingMs: number;
}

// The preview's sample in preview, null without block data
function readResetWindow(item: WidgetItem, context: RenderContext, nowMs: number): ResetReading | null {
    const inverted = isUsageInverted(item);
    if (context.isPreview) {
        return {
            barPercent: inverted ? 100 - PREVIEW_ELAPSED_PERCENT : PREVIEW_ELAPSED_PERCENT,
            remainingMs: PREVIEW_REMAINING_MS
        };
    }

    const window = resolveUsageWindowWithFallback(context.usageData ?? {}, context.blockMetrics, nowMs);
    if (!window) {
        return null;
    }
    return { barPercent: inverted ? window.remainingPercent : window.elapsedPercent, remainingMs: window.remainingMs };
}

export class BlockResetTimerWidget implements Widget {
    getDefaultColor(): string { return 'brightBlue'; }
    getDescription(): string { return 'Shows time remaining until current 5hr block reset window'; }
    getDetails(): string { return 'Time until the current 5-hour block resets and Block Usage drops back to zero. If you are near the limit, this is how long until you can work at full speed again.'; }
    getDisplayName(): string { return 'Block Reset Timer'; }
    getCategory(): string { return 'Usage'; }
    getLabelPrefix(item: WidgetItem): string {
        const displayMode = getUsageDisplayMode(item);
        return isUsageProgressMode(displayMode) || isUsageSliderMode(displayMode) ? BAR_LABEL : LABEL;
    }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return {
            displayText: this.getDisplayName(),
            modifierText: getUsageDisplayModifierText(item, { includeCompact: true, includeDate: true })
        };
    }

    getHideableStates(): HideableState[] {
        return [USAGE_NO_DATA_HIDEABLE_STATE, SESSION_UNDER_LIMIT_HIDEABLE_STATE, ESTIMATED_HIDEABLE_STATE];
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        if (action === 'toggle-progress') {
            return cycleUsageDisplayMode(item, ['compact', 'absolute'], true);
        }

        if (action === 'toggle-invert') {
            return toggleUsageInverted(item);
        }

        if (action === 'toggle-compact') {
            return toggleUsageCompact(item);
        }

        if (action === 'toggle-date') {
            return toggleUsageDateMode(item);
        }

        if (action === 'toggle-hour-format') {
            return toggleUsageHourFormat(item);
        }

        return null;
    }

    // The bar modes' percentage (elapsed, or remaining when inverted), else the
    // minutes left, which the reset date mode's clock time stands for too;
    // null without block data
    getNumericValue(context: RenderContext, item: WidgetItem): number | null {
        const reading = readResetWindow(item, context, Date.now());
        if (!reading) {
            return null;
        }
        return usesUsageBar(item) ? reading.barPercent : Math.floor(reading.remainingMs / MINUTE_MS);
    }

    getThresholdPreset(_item: WidgetItem): ThresholdStop[] {
        return [];
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const compact = isUsageCompact(item);
        const dateMode = isUsageDateMode(item);
        const format = resolveNumberFormat('percent', item, settings);
        const nowMs = Date.now();
        const reading = readResetWindow(item, context, nowMs);

        if (context.isPreview && reading) {
            const bar = formatUsageBar(item, reading.barPercent, format, { item, settings, context });
            if (bar !== null) {
                return formatRawOrLabeledValue(item, this.getLabelPrefix(item), bar);
            }

            if (dateMode) {
                const resetAt = formatUsageResetAt(
                    BLOCK_RESET_PREVIEW_AT,
                    compact,
                    getUsageTimezone(item),
                    getUsageLocale(item),
                    isUsage12HourClock(item)
                );
                return formatRawOrLabeledValue(item, this.getLabelPrefix(item), resetAt ?? (compact ? '03-12 08:30Z' : '2026-03-12 08:30 UTC'));
            }

            return formatRawOrLabeledValue(item, this.getLabelPrefix(item), formatUsageDuration(reading.remainingMs, compact));
        }

        const usageData = context.usageData ?? {};
        if (!isAtSessionLimit(context) && isHidden(item, SESSION_UNDER_LIMIT_HIDEABLE_STATE.key)) {
            return null;
        }

        if (!reading) {
            if (isHidden(item, USAGE_NO_DATA_HIDEABLE_STATE.key)) {
                return null;
            }

            if (usageData.error) {
                return getUsageErrorMessage(usageData.error);
            }

            return formatRawOrLabeledValue(item, this.getLabelPrefix(item), USAGE_TIMER_LOADING_MESSAGE);
        }

        // No reported reset time that gives a window: it came from transcripts
        if (isHidden(item, ESTIMATED_HIDEABLE_STATE.key) && !getUsageWindowFromResetAt(usageData.sessionResetAt, nowMs)) {
            return null;
        }

        // The window's reset has passed: say so, rather than a run-out timer
        if (reading.remainingMs <= 0) {
            return formatRawOrLabeledValue(item, this.getLabelPrefix(item), USAGE_WINDOW_RESET_MESSAGE);
        }

        const bar = formatUsageBar(item, reading.barPercent, format, { item, settings, context });
        if (bar !== null) {
            return formatRawOrLabeledValue(item, this.getLabelPrefix(item), bar);
        }

        if (dateMode) {
            const timezone = getUsageTimezone(item);
            const locale = getUsageLocale(item);
            // A window from transcript blocks has no reported reset time, but
            // its reset is just as known: the end of the block
            const sessionResetAt = usageData.sessionResetAt ?? new Date(nowMs + reading.remainingMs).toISOString();
            const resetAt = formatUsageResetAt(sessionResetAt, compact, timezone, locale, isUsage12HourClock(item));
            if (resetAt) {
                return formatRawOrLabeledValue(item, this.getLabelPrefix(item), resetAt);
            }
        }

        const remainingTime = formatUsageDuration(reading.remainingMs, compact);
        return formatRawOrLabeledValue(item, this.getLabelPrefix(item), remainingTime);
    }

    getCustomKeybinds(item?: WidgetItem): CustomKeybind[] {
        return getUsageTimerCustomKeybinds(item, {
            includeDate: true,
            includeHourFormat: true,
            includeLocale: true,
            includeTimezone: true
        });
    }

    renderEditor(props: WidgetEditorProps): React.ReactElement | null {
        if (props.action === LOCALE_EDITOR_ACTION) {
            return renderUsageLocaleEditor(props);
        }

        if (props.action === TIMEZONE_EDITOR_ACTION) {
            return renderUsageTimezoneEditor(props);
        }

        return null;
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
    hasProgressBar(): boolean { return true; }
    // Bars color their gradient and shimmer cells themselves
    colorsOnlyItsRuns(item: WidgetItem): boolean { return usesUsageBar(item); }
    supportsNumberFormat(): boolean { return true; }
}
