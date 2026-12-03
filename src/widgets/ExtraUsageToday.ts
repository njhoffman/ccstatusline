import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    HideableState,
    ThresholdStop,
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';
import { resolveNumberFormat } from '../utils/number-format';
import { getUsageErrorMessage } from '../utils/usage';

import { formatUsageCurrency } from './shared/currency';
import { EXTRA_USAGE_DISABLED_HIDEABLE_STATE } from './shared/extra-usage-disabled';
import { isHidden } from './shared/hideable';
import { formatRawOrLabeledValue } from './shared/raw-or-labeled';
import { USAGE_NO_DATA_HIDEABLE_STATE } from './shared/usage-display';

const LABEL = 'Overage Today: ';
const PREVIEW_DOLLARS = 46.1;

export class ExtraUsageTodayWidget implements Widget {
    getDefaultColor(): string { return 'green'; }
    getDescription(): string { return 'Shows the extra usage spent today (since 00:00 UTC), including claude.ai and other machines'; }
    getDetails(): string { return 'Dollars of extra usage spent since 00:00 UTC, across every session and device on the account. It compares the monthly total with a baseline saved at the first reading of the UTC day, so before that first reading it starts counting from then, or from zero on the first of the month.'; }
    getDisplayName(): string { return 'Extra Usage Today'; }
    getCategory(): string { return 'Usage'; }
    getLabelPrefix(): string { return LABEL; }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return { displayText: this.getDisplayName() };
    }

    getHideableStates(): HideableState[] {
        return [EXTRA_USAGE_DISABLED_HIDEABLE_STATE, USAGE_NO_DATA_HIDEABLE_STATE];
    }

    // Dollars spent today; null when extra usage is off or today's figure is
    // not known yet
    getNumericValue(context: RenderContext, _item: WidgetItem): number | null {
        if (context.isPreview) {
            return PREVIEW_DOLLARS;
        }

        const data = context.usageData ?? {};
        if (data.extraUsageEnabled !== true || data.extraUsageUsed === undefined || data.extraUsageUsedToday === undefined) {
            return null;
        }
        // extraUsageUsedToday is in cents
        return data.extraUsageUsedToday / 100;
    }

    getThresholdPreset(_item: WidgetItem): ThresholdStop[] {
        return [];
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const format = resolveNumberFormat('cost', item, settings);
        if (context.isPreview) {
            return formatRawOrLabeledValue(item, LABEL, formatUsageCurrency(PREVIEW_DOLLARS, undefined, format));
        }

        const data = context.usageData ?? {};
        if (data.extraUsageEnabled === false) {
            return isHidden(item, EXTRA_USAGE_DISABLED_HIDEABLE_STATE.key)
                ? null
                : formatRawOrLabeledValue(item, LABEL, 'n/a');
        }
        if (data.extraUsageEnabled !== true || data.extraUsageUsed === undefined) {
            if (data.error) {
                return isHidden(item, USAGE_NO_DATA_HIDEABLE_STATE.key)
                    ? null
                    : getUsageErrorMessage(data.error);
            }
            return null;
        }

        // Missing until a usage fetch has run since the UTC day began.
        const todayDollars = this.getNumericValue(context, item);
        if (todayDollars === null) {
            return null;
        }

        const formatted = formatUsageCurrency(todayDollars, data.extraUsageCurrency, format);
        return formatRawOrLabeledValue(item, LABEL, formatted);
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
    supportsNumberFormat(): boolean { return true; }
}
