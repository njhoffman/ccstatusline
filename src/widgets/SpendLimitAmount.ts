import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    CustomKeybind,
    ThresholdStop,
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';
import { resolveNumberFormat } from '../utils/number-format';

import { formatUsageCurrency } from './shared/currency';
import { makeModifierText } from './shared/editor-display';
import {
    isMetadataFlagEnabled,
    removeMetadataKeys
} from './shared/metadata';
import { formatRawOrLabeledValue } from './shared/raw-or-labeled';
import { getSpendLimitPeriodSuffix } from './shared/spend-limit-period';

const LABEL = 'Spend: ';
const PREVIEW_SPEND = { spendLimitUsedUsd: 314.12, spendLimitLimitUsd: 500, spendLimitPeriod: 'monthly' };

// Appends the limit's period to the limit, `$500.00/mo`; off by default
const PERIOD_METADATA_KEY = 'showPeriod';
const TOGGLE_PERIOD_ACTION = 'toggle-period';

function isPeriodShown(item: WidgetItem): boolean {
    return isMetadataFlagEnabled(item, PERIOD_METADATA_KEY);
}

// Off is the absence of the key, so an item left at its defaults stores nothing
function togglePeriod(item: WidgetItem): WidgetItem {
    if (isPeriodShown(item)) {
        return removeMetadataKeys(item, [PERIOD_METADATA_KEY]);
    }
    return { ...item, metadata: { ...item.metadata, [PERIOD_METADATA_KEY]: 'true' } };
}

export class SpendLimitAmountWidget implements Widget {
    getDefaultColor(): string { return 'brightMagenta'; }
    getDescription(): string { return 'Shows spend against your Claude apps gateway spend limit in US dollars'; }
    getDetails(): string { return 'Dollars spent against the spend limit on your Claude apps gateway. The same limit as Spend Limit Usage, shown as an amount instead of a percentage. It can add the limit\'s period to the limit ($500.00/mo) when the gateway reports one.'; }
    getDisplayName(): string { return 'Spend Limit Amount'; }
    getCategory(): string { return 'Usage'; }
    getLabelPrefix(): string { return LABEL; }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return {
            displayText: this.getDisplayName(),
            modifierText: isPeriodShown(item) ? makeModifierText(['period']) : undefined
        };
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        return action === TOGGLE_PERIOD_ACTION ? togglePeriod(item) : null;
    }

    getCustomKeybinds(): CustomKeybind[] {
        return [{ key: 'p', label: '(p)eriod suffix', action: TOGGLE_PERIOD_ACTION }];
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
        // A period this version doesn't know gets no suffix
        const suffix = isPeriodShown(item) ? (getSpendLimitPeriodSuffix(data.spendLimitPeriod) ?? '') : '';
        const limit = `${formatUsageCurrency(data.spendLimitLimitUsd, 'USD', format)}${suffix}`;

        return formatRawOrLabeledValue(item, LABEL, `${used} / ${limit}`);
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
    supportsNumberFormat(): boolean { return true; }
}
