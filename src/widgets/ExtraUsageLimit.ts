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

const LABEL = 'Overage Limit: ';
// Matches the Extra Usage Used ($106) and Remaining ($3,894) samples
const PREVIEW_DOLLARS = 4000;

export class ExtraUsageLimitWidget implements Widget {
    getDefaultColor(): string { return 'green'; }
    getDescription(): string { return 'Shows your monthly extra usage limit (Pro/Max overage or Enterprise spend)'; }
    getDetails(): string { return 'The ceiling on extra usage for the month, which applies once your plan\'s included limits run out. Read it next to Extra Usage Used or Extra Usage Remaining to see how much room is left.'; }
    getDisplayName(): string { return 'Extra Usage Limit'; }
    getCategory(): string { return 'Usage'; }
    getLabelPrefix(): string { return LABEL; }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return { displayText: this.getDisplayName() };
    }

    getHideableStates(): HideableState[] {
        return [EXTRA_USAGE_DISABLED_HIDEABLE_STATE, USAGE_NO_DATA_HIDEABLE_STATE];
    }

    // The monthly limit in dollars; null when extra usage is off or no limit is set
    getNumericValue(context: RenderContext, _item: WidgetItem): number | null {
        if (context.isPreview) {
            return PREVIEW_DOLLARS;
        }

        const data = context.usageData ?? {};
        if (data.extraUsageEnabled !== true || data.extraUsageLimit === undefined) {
            return null;
        }
        // extraUsageLimit is in cents
        return data.extraUsageLimit / 100;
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
        if (data.extraUsageEnabled !== true) {
            if (data.error) {
                return isHidden(item, USAGE_NO_DATA_HIDEABLE_STATE.key)
                    ? null
                    : getUsageErrorMessage(data.error);
            }
            return null;
        }

        // Once extra usage is known to be on, a missing monthly limit means
        // none is set, not that the data is still loading (#413).
        const limitDollars = this.getNumericValue(context, item);
        if (limitDollars === null) {
            return formatRawOrLabeledValue(item, LABEL, 'none');
        }

        const formatted = formatUsageCurrency(limitDollars, data.extraUsageCurrency, format);

        return formatRawOrLabeledValue(item, LABEL, formatted);
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
    supportsNumberFormat(): boolean { return true; }
}
