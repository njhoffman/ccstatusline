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
    resolveWeeklyUsageWindow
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
    USAGE_NO_DATA_HIDEABLE_STATE,
    USAGE_TIMER_LOADING_MESSAGE,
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

const LABEL = 'Weekly Reset: ';
const BAR_LABEL = 'Weekly Reset ';

const WEEKLY_PREVIEW_DURATION_MS = 36.5 * 60 * 60 * 1000;
const WEEKLY_RESET_PREVIEW_AT = '2026-03-15T08:30:00.000Z';
const MINUTE_MS = 60 * 1000;
// The preview's bars: 10% of the week elapsed
const PREVIEW_ELAPSED_PERCENT = 10;

interface WeeklyReading {
    // The share the bars fill: elapsed, or remaining when inverted
    barPercent: number;
    remainingMs: number;
}

// The preview's sample in preview, null without weekly usage data
function readWeeklyWindow(item: WidgetItem, context: RenderContext): WeeklyReading | null {
    const inverted = isUsageInverted(item);
    if (context.isPreview) {
        return {
            barPercent: inverted ? 100 - PREVIEW_ELAPSED_PERCENT : PREVIEW_ELAPSED_PERCENT,
            remainingMs: WEEKLY_PREVIEW_DURATION_MS
        };
    }

    const window = resolveWeeklyUsageWindow(context.usageData ?? {});
    if (!window) {
        return null;
    }
    return { barPercent: inverted ? window.remainingPercent : window.elapsedPercent, remainingMs: window.remainingMs };
}

export class WeeklyResetTimerWidget implements Widget {
    getDefaultColor(): string { return 'brightBlue'; }
    getDescription(): string { return 'Shows time remaining until weekly usage reset'; }
    getDetails(): string { return 'Time until the weekly usage limits reset. Read it with Weekly Usage to judge how much of the remaining limit you can spend per day before the reset.'; }
    getDisplayName(): string { return 'Weekly Reset Timer'; }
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

    getHideableStates(): HideableState[] {
        return [USAGE_NO_DATA_HIDEABLE_STATE];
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

    // The bar modes' percentage (elapsed, or remaining when inverted), else the
    // minutes left, which the reset date mode's clock time stands for too;
    // null without weekly usage data
    getNumericValue(context: RenderContext, item: WidgetItem): number | null {
        const reading = readWeeklyWindow(item, context);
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
        const useDays = !isUsageHoursOnly(item);
        const format = resolveNumberFormat('percent', item, settings);
        const reading = readWeeklyWindow(item, context);

        if (context.isPreview && reading) {
            const bar = formatUsageBar(item, reading.barPercent, format, { item, settings, context });
            if (bar !== null) {
                return formatRawOrLabeledValue(item, this.getLabelPrefix(item), bar);
            }

            if (dateMode) {
                const weekday = isUsageWeekdayEnabled(item);
                const resetAt = formatUsageResetAt(
                    WEEKLY_RESET_PREVIEW_AT,
                    compact,
                    getUsageTimezone(item),
                    getUsageLocale(item),
                    isUsage12HourClock(item),
                    weekday
                );
                const fallback = weekday
                    ? (compact ? 'Sun 08:30Z' : 'Sun 08:30 UTC')
                    : (compact ? '03-15 08:30Z' : '2026-03-15 08:30 UTC');
                return formatRawOrLabeledValue(item, this.getLabelPrefix(item), resetAt ?? fallback);
            }

            return formatRawOrLabeledValue(item, this.getLabelPrefix(item), formatUsageDuration(reading.remainingMs, compact, useDays));
        }

        const usageData = context.usageData ?? {};
        if (!reading) {
            if (isHidden(item, USAGE_NO_DATA_HIDEABLE_STATE.key)) {
                return null;
            }

            if (usageData.error) {
                return getUsageErrorMessage(usageData.error);
            }

            return formatRawOrLabeledValue(item, this.getLabelPrefix(item), USAGE_TIMER_LOADING_MESSAGE);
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
            const resetAt = formatUsageResetAt(usageData.weeklyResetAt, compact, timezone, locale, isUsage12HourClock(item), isUsageWeekdayEnabled(item));
            if (resetAt) {
                return formatRawOrLabeledValue(item, this.getLabelPrefix(item), resetAt);
            }
        }

        const remainingTime = formatUsageDuration(reading.remainingMs, compact, useDays);
        return formatRawOrLabeledValue(item, this.getLabelPrefix(item), remainingTime);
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
