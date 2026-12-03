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
import { getUsageErrorMessage } from '../utils/usage';

import { formatUsageCurrency } from './shared/currency';
import { countBudgetDaysLeft } from './shared/daily-budget';
import { EXTRA_USAGE_DISABLED_HIDEABLE_STATE } from './shared/extra-usage-disabled';
import { isHidden } from './shared/hideable';
import {
    isMetadataFlagEnabled,
    toggleMetadataFlag
} from './shared/metadata';
import { formatRawOrLabeledValue } from './shared/raw-or-labeled';
import { USAGE_NO_DATA_HIDEABLE_STATE } from './shared/usage-display';

const LABEL = 'Daily Budget: ';
const WEEKDAYS_ONLY_KEY = 'weekdaysOnly';
const TOGGLE_WEEKDAYS_ACTION = 'toggle-weekdays';
// The Extra Usage Remaining sample ($3,894) over 20 days, so the preview
// doesn't change with the date
const PREVIEW_DAILY_DOLLARS = 3894 / 20;

function isWeekdaysOnly(item: WidgetItem): boolean {
    return isMetadataFlagEnabled(item, WEEKDAYS_ONLY_KEY);
}

export class ExtraUsageDailyBudgetWidget implements Widget {
    getDefaultColor(): string { return 'green'; }
    getDescription(): string { return 'Shows what\'s left of your monthly extra usage limit per day left in the month, optionally counting weekdays only'; }
    getDetails(): string { return 'What is left of your monthly extra usage limit divided by the days left in the month, or weekdays only. Spend less than this each day and the limit lasts until the month resets.'; }
    getDisplayName(): string { return 'Extra Usage Daily Budget'; }
    getCategory(): string { return 'Usage'; }
    getLabelPrefix(): string { return LABEL; }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return {
            displayText: this.getDisplayName(),
            modifierText: isWeekdaysOnly(item) ? '(weekdays)' : undefined
        };
    }

    getCustomKeybinds(item?: WidgetItem): CustomKeybind[] {
        const label = item && isWeekdaysOnly(item) ? '(w) count weekends' : '(w)eekdays only';
        return [{ key: 'w', label, action: TOGGLE_WEEKDAYS_ACTION }];
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        return action === TOGGLE_WEEKDAYS_ACTION ? toggleMetadataFlag(item, WEEKDAYS_ONLY_KEY) : null;
    }

    getHideableStates(): HideableState[] {
        return [EXTRA_USAGE_DISABLED_HIDEABLE_STATE, USAGE_NO_DATA_HIDEABLE_STATE];
    }

    // Dollars per day left; null when extra usage is off or the data lacks it
    getNumericValue(context: RenderContext, item: WidgetItem): number | null {
        if (context.isPreview) {
            return PREVIEW_DAILY_DOLLARS;
        }

        const data = context.usageData ?? {};
        if (data.extraUsageEnabled !== true || data.extraUsageLimit === undefined || data.extraUsageUsed === undefined) {
            return null;
        }

        // Both extraUsageLimit and extraUsageUsed are in cents
        const remainingDollars = Math.max(0, data.extraUsageLimit - data.extraUsageUsed) / 100;
        return remainingDollars / countBudgetDaysLeft(Date.now(), isWeekdaysOnly(item));
    }

    getThresholdPreset(_item: WidgetItem): ThresholdStop[] {
        return [];
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const format = resolveNumberFormat('cost', item, settings);
        if (context.isPreview) {
            return formatRawOrLabeledValue(item, LABEL, formatUsageCurrency(PREVIEW_DAILY_DOLLARS, undefined, format));
        }

        const data = context.usageData ?? {};
        if (data.extraUsageEnabled === false) {
            return isHidden(item, EXTRA_USAGE_DISABLED_HIDEABLE_STATE.key)
                ? null
                : formatRawOrLabeledValue(item, LABEL, 'n/a');
        }
        const dailyDollars = this.getNumericValue(context, item);
        if (dailyDollars === null) {
            if (data.error) {
                return isHidden(item, USAGE_NO_DATA_HIDEABLE_STATE.key)
                    ? null
                    : getUsageErrorMessage(data.error);
            }
            return null;
        }

        const formatted = formatUsageCurrency(dailyDollars, data.extraUsageCurrency, format);

        return formatRawOrLabeledValue(item, LABEL, formatted);
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
    supportsNumberFormat(): boolean { return true; }
}
