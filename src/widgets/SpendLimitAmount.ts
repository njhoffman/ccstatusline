import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    ThresholdStop,
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';
import { resolveNumberFormat } from '../utils/number-format';

import { formatUsageCurrency } from './shared/currency';
import { formatRawOrLabeledValue } from './shared/raw-or-labeled';

const LABEL = 'Spend: ';
const PREVIEW_SPEND = { spendLimitUsedUsd: 314.12, spendLimitLimitUsd: 500 };

export class SpendLimitAmountWidget implements Widget {
    getDefaultColor(): string { return 'brightMagenta'; }
    getDescription(): string { return 'Shows spend against your Claude apps gateway spend limit in US dollars'; }
    getDetails(): string { return 'Dollars spent against the spend limit on your Claude apps gateway. The same limit as Spend Limit Usage, shown as an amount instead of a percentage.'; }
    getDisplayName(): string { return 'Spend Limit Amount'; }
    getCategory(): string { return 'Usage'; }
    getLabelPrefix(): string { return LABEL; }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return { displayText: this.getDisplayName() };
    }

    // The dollars spent, not the limit after them; null unless both are known,
    // as the widget then shows nothing
    getNumericValue(context: RenderContext, _item: WidgetItem): number | null {
        const data = context.isPreview ? PREVIEW_SPEND : context.usageData;
        if (data?.spendLimitUsedUsd === undefined || data.spendLimitLimitUsd === undefined) {
            return null;
        }
        return data.spendLimitUsedUsd;
    }

    getThresholdPreset(_item: WidgetItem): ThresholdStop[] {
        return [];
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const format = resolveNumberFormat('cost', item, settings);
        const data = context.isPreview ? PREVIEW_SPEND : context.usageData;

        // Both dollar fields can be absent even when the limit itself is reported
        if (data?.spendLimitUsedUsd === undefined || data.spendLimitLimitUsd === undefined) {
            return null;
        }

        const used = formatUsageCurrency(data.spendLimitUsedUsd, 'USD', format);
        const limit = formatUsageCurrency(data.spendLimitLimitUsd, 'USD', format);

        return formatRawOrLabeledValue(item, LABEL, `${used} / ${limit}`);
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
    supportsNumberFormat(): boolean { return true; }
}
