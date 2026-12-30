import type React from 'react';

import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    CustomKeybind,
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
    formatUsageResetAt
} from '../utils/usage';

import {
    LOCALE_EDITOR_ACTION,
    renderUsageLocaleEditor
} from './shared/locale-editor';
import { formatRawOrLabeledValue } from './shared/raw-or-labeled';
import { getSpendLimitPeriodStartMs } from './shared/spend-limit-period';
import {
    TIMEZONE_EDITOR_ACTION,
    renderUsageTimezoneEditor
} from './shared/timezone-editor';
import {
    cycleUsageDisplayMode,
    formatUsageBar,
    getDayResetTimerCustomKeybinds,
    getDayResetTimerModifierText,
    getUsageDisplayMode,
    getUsageLocale,
    getUsageTimezone,
    isUsage12HourClock,
    isUsageCompact,
    isUsageDateMode,
    isUsageHoursOnly,
    isUsageInverted,
    isUsageProgressMode,
    isUsageSliderMode,
    isUsageWeekdayEnabled,
    toggleUsageCompact,
    toggleUsageDateMode,
    toggleUsageHourFormat,
    toggleUsageHoursOnly,
    toggleUsageInverted,
    toggleUsageWeekday,
    usesUsageBar
} from './shared/usage-display';

const LABEL = 'Spend Reset: ';
const BAR_LABEL = 'Spend Reset ';

const MINUTE_MS = 60 * 1000;
// The preview's sample: a monthly limit with 12d 4hr left, the bars at 60% elapsed
const PREVIEW_REMAINING_MS = (12 * 24 + 4) * 60 * MINUTE_MS;
const PREVIEW_RESET_AT = '2026-04-01T00:00:00.000Z';
const PREVIEW_ELAPSED_PERCENT = 60;

interface SpendLimitReading {
    // The share the bars fill (elapsed, or remaining when inverted); null when
    // the period is one this version doesn't know, so its start isn't either
    barPercent: number | null;
    remainingMs: number;
    resetAt: string;
}

function clampPercent(value: number): number {
    return Math.min(100, Math.max(0, value));
}

// The preview's sample in preview, null without a reported reset time
function readSpendLimitWindow(item: WidgetItem, context: RenderContext, nowMs: number): SpendLimitReading | null {
    const inverted = isUsageInverted(item);
    if (context.isPreview) {
        return {
            barPercent: inverted ? 100 - PREVIEW_ELAPSED_PERCENT : PREVIEW_ELAPSED_PERCENT,
            remainingMs: PREVIEW_REMAINING_MS,
            resetAt: PREVIEW_RESET_AT
        };
    }

    const resetAt = context.usageData?.spendLimitResetAt;
    const resetAtMs = resetAt === undefined ? Number.NaN : Date.parse(resetAt);
    if (resetAt === undefined || Number.isNaN(resetAtMs)) {
        return null;
    }

    const remainingMs = Math.max(0, resetAtMs - nowMs);
    const startAtMs = getSpendLimitPeriodStartMs(context.usageData?.spendLimitPeriod, resetAtMs);
    let barPercent: number | null = null;
    if (startAtMs !== null && resetAtMs > startAtMs) {
        const elapsedPercent = clampPercent(((nowMs - startAtMs) / (resetAtMs - startAtMs)) * 100);
        barPercent = inverted ? 100 - elapsedPercent : elapsedPercent;
    }

    return { barPercent, remainingMs, resetAt };
}

export class SpendLimitResetTimerWidget implements Widget {
    getDefaultColor(): string { return 'brightMagenta'; }
    getDescription(): string { return 'Shows time remaining until your Claude apps gateway spend limit resets'; }
    getDetails(): string { return 'Time until the spend limit on your Claude apps gateway resets and Spend Limit Usage starts again from zero. Its bars show how much of the limit\'s period has gone by, when the gateway reports a daily, weekly, monthly or yearly period.'; }
    getDisplayName(): string { return 'Spend Limit Reset Timer'; }
    getCategory(): string { return 'Usage'; }
    getLabelPrefix(item: WidgetItem): string {
        const displayMode = getUsageDisplayMode(item);
        return isUsageProgressMode(displayMode) || isUsageSliderMode(displayMode) ? BAR_LABEL : LABEL;
    }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return {
            displayText: this.getDisplayName(),
            modifierText: getDayResetTimerModifierText(item)
        };
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        if (action === 'toggle-progress') {
            return cycleUsageDisplayMode(item, ['compact', 'hours', 'absolute'], true);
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

        if (action === 'toggle-weekday') {
            return toggleUsageWeekday(item);
        }

        if (action === 'toggle-hours') {
            return toggleUsageHoursOnly(item);
        }

        return null;
    }

    // The bar modes' percentage (elapsed, or remaining when inverted) when the
    // period is known, else the minutes left, which the reset date mode's
    // clock time stands for too; null without a reported reset time
    getNumericValue(context: RenderContext, item: WidgetItem): number | null {
        const reading = readSpendLimitWindow(item, context, Date.now());
        if (!reading) {
            return null;
        }
        if (usesUsageBar(item) && reading.barPercent !== null) {
            return reading.barPercent;
        }
        return Math.floor(reading.remainingMs / MINUTE_MS);
    }

    getThresholdPreset(_item: WidgetItem): ThresholdStop[] {
        return [];
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const compact = isUsageCompact(item);
        const useDays = !isUsageHoursOnly(item);
        const format = resolveNumberFormat('percent', item, settings);
        const reading = readSpendLimitWindow(item, context, Date.now());

        // Like the other spend limit widgets: no spend limit, nothing to show.
        // The payload is its only source, so there is nothing to wait for.
        if (!reading) {
            return null;
        }

        // The period's reset has passed: say so, rather than a run-out timer
        if (!context.isPreview && reading.remainingMs <= 0) {
            return formatRawOrLabeledValue(item, this.getLabelPrefix(item), USAGE_WINDOW_RESET_MESSAGE);
        }

        if (reading.barPercent !== null) {
            const bar = formatUsageBar(item, reading.barPercent, format, { item, settings, context });
            if (bar !== null) {
                return formatRawOrLabeledValue(item, this.getLabelPrefix(item), bar);
            }
        }

        if (isUsageDateMode(item) && !usesUsageBar(item)) {
            const resetAt = formatUsageResetAt(
                reading.resetAt,
                compact,
                getUsageTimezone(item),
                getUsageLocale(item),
                isUsage12HourClock(item),
                isUsageWeekdayEnabled(item)
            );
            if (resetAt) {
                return formatRawOrLabeledValue(item, this.getLabelPrefix(item), resetAt);
            }
        }

        // Also a bar mode's, for a period this version doesn't know
        return formatRawOrLabeledValue(item, this.getLabelPrefix(item), formatUsageDuration(reading.remainingMs, compact, useDays));
    }

    getCustomKeybinds(item?: WidgetItem): CustomKeybind[] {
        return getDayResetTimerCustomKeybinds(item);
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
