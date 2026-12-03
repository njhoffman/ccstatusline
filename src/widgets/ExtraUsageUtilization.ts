import type {
    RenderContext,
    RenderUsageData
} from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    CustomKeybind,
    HideableState,
    ThresholdStop,
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';
import {
    formatPercent,
    resolveNumberFormat
} from '../utils/number-format';
import { getPercentPreset } from '../utils/threshold-colors';
import { getUsageErrorMessage } from '../utils/usage';

import { EXTRA_USAGE_DISABLED_HIDEABLE_STATE } from './shared/extra-usage-disabled';
import { isHidden } from './shared/hideable';
import { formatRawOrLabeledValue } from './shared/raw-or-labeled';
import {
    USAGE_NO_DATA_HIDEABLE_STATE,
    cycleUsageDisplayMode,
    formatUsageBar,
    getUsageDisplayModifierText,
    getUsagePercentCustomKeybinds,
    isUsageInverted,
    toggleUsageInverted,
    usesUsageBar
} from './shared/usage-display';

// The usage API reports `utilization: null` until the first charge of the month,
// while still reporting the amount spent and the monthly limit (both in cents).
function getExtraUsageUtilization(data: RenderUsageData): number | undefined {
    if (data.extraUsageUtilization !== undefined) {
        return data.extraUsageUtilization;
    }
    if (data.extraUsageUsed === undefined || data.extraUsageLimit === undefined || data.extraUsageLimit <= 0) {
        return undefined;
    }
    return data.extraUsageUsed / data.extraUsageLimit * 100;
}
const LABEL = 'Overage: ';
const PREVIEW_PERCENT = 2.6;

// The percentage shown: used, or left when inverted; the preview's sample in
// preview, null when extra usage is off or the data lacks it
function getShownPercent(item: WidgetItem, context: RenderContext): number | null {
    const inverted = isUsageInverted(item);
    if (context.isPreview) {
        return inverted ? 100 - PREVIEW_PERCENT : PREVIEW_PERCENT;
    }

    const data = context.usageData ?? {};
    const utilization = getExtraUsageUtilization(data);
    if (data.extraUsageEnabled !== true || utilization === undefined) {
        return null;
    }

    // utilization is a percentage (0-100), not a fraction
    const percent = Math.max(0, Math.min(100, utilization));
    return inverted ? 100 - percent : percent;
}

export class ExtraUsageUtilizationWidget implements Widget {
    getDefaultColor(): string { return 'green'; }
    getDescription(): string { return 'Shows extra usage as a percentage of your monthly limit (Pro/Max overage or Enterprise spend)'; }
    getDetails(): string { return 'Extra usage spent as a share of your monthly extra usage limit. Extra usage is the billed fallback that keeps you working after plan limits run out; at 100% that fallback is used up until the month resets.'; }
    getDisplayName(): string { return 'Extra Usage Utilization'; }
    getCategory(): string { return 'Usage'; }
    getLabelPrefix(): string { return LABEL; }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return {
            displayText: this.getDisplayName(),
            modifierText: getUsageDisplayModifierText(item, { showUsageDirection: true })
        };
    }

    getHideableStates(): HideableState[] {
        return [EXTRA_USAGE_DISABLED_HIDEABLE_STATE, USAGE_NO_DATA_HIDEABLE_STATE];
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        if (action === 'toggle-progress') {
            return cycleUsageDisplayMode(item, [], true, true);
        }

        if (action === 'toggle-invert') {
            return toggleUsageInverted(item);
        }

        return null;
    }

    getNumericValue(context: RenderContext, item: WidgetItem): number | null {
        return getShownPercent(item, context);
    }

    getThresholdPreset(item: WidgetItem): ThresholdStop[] {
        return getPercentPreset(isUsageInverted(item));
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const format = resolveNumberFormat('percent', item, settings);
        const renderedPercent = getShownPercent(item, context);

        if (context.isPreview && renderedPercent !== null) {
            const bar = formatUsageBar(item, renderedPercent, format, { item, settings, context });
            if (bar !== null) {
                return formatRawOrLabeledValue(item, this.getLabelPrefix(), bar);
            }

            return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatPercent(renderedPercent, format));
        }

        const data = context.usageData ?? {};
        if (data.extraUsageEnabled === false) {
            return isHidden(item, EXTRA_USAGE_DISABLED_HIDEABLE_STATE.key)
                ? null
                : formatRawOrLabeledValue(item, this.getLabelPrefix(), 'n/a');
        }
        if (renderedPercent === null) {
            if (data.error) {
                return isHidden(item, USAGE_NO_DATA_HIDEABLE_STATE.key)
                    ? null
                    : getUsageErrorMessage(data.error);
            }
            return null;
        }

        const bar = formatUsageBar(item, renderedPercent, format, { item, settings, context });
        if (bar !== null) {
            return formatRawOrLabeledValue(item, this.getLabelPrefix(), bar);
        }

        return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatPercent(renderedPercent, format));
    }

    getCustomKeybinds(item?: WidgetItem): CustomKeybind[] {
        return getUsagePercentCustomKeybinds(item, false);
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
    hasProgressBar(): boolean { return true; }
    // Bars color their gradient and shimmer cells themselves
    colorsOnlyItsRuns(item: WidgetItem): boolean { return usesUsageBar(item); }
    supportsNumberFormat(): boolean { return true; }
}
