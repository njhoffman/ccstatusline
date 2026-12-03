import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    CustomKeybind,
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

import { formatRawOrLabeledValue } from './shared/raw-or-labeled';
import {
    getUsageDirectionKeybind,
    getUsageTextModifierText,
    isUsageInverted,
    toggleUsageInverted
} from './shared/usage-display';

const LABEL = '→';
// On pace for the limit, so the preview reads with Block Limit Timer's
const PREVIEW_PROJECTED_PERCENT = 100;

export class BlockForecastWidget implements Widget {
    getDefaultColor(): string { return 'brightBlue'; }
    getDescription(): string { return 'Projected usage of the 5-hour block at its reset, from the recent pace; hidden until there\'s a forecast'; }
    getDetails(): string { return 'Where the 5-hour block is heading if the recent pace holds. Over 100% means you would hit the limit before the block resets, so it is a cue to slow down or switch to a cheaper model. It is a projection, and it moves as your pace changes.'; }
    getDisplayName(): string { return 'Block Forecast'; }
    getCategory(): string { return 'Usage'; }
    getLabelPrefix(): string { return LABEL; }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return {
            displayText: this.getDisplayName(),
            modifierText: getUsageTextModifierText(item, { showUsageDirection: true })
        };
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        return action === 'toggle-invert' ? toggleUsageInverted(item) : null;
    }

    // The projected percentage, used or left by the item's direction; null
    // without a forecast
    getNumericValue(context: RenderContext, item: WidgetItem): number | null {
        const projectedPercent = context.isPreview ? PREVIEW_PROJECTED_PERCENT : context.sessionForecast?.projectedPercent;
        if (projectedPercent === undefined) {
            return null;
        }
        return isUsageInverted(item) ? 100 - projectedPercent : projectedPercent;
    }

    getThresholdPreset(item: WidgetItem): ThresholdStop[] {
        return getPercentPreset(isUsageInverted(item));
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const format = resolveNumberFormat('percent', item, settings);
        const projectedPercent = this.getNumericValue(context, item);
        if (projectedPercent === null) {
            return null;
        }

        const projected = formatPercent(projectedPercent, format);
        const forecast = context.sessionForecast;
        if (!context.isPreview && forecast) {
            // Nothing to add when the projection would only repeat the current value.
            const currentPercent = isUsageInverted(item) ? 100 - forecast.currentPercent : forecast.currentPercent;
            if (projected === formatPercent(currentPercent, format)) {
                return null;
            }
        }

        return formatRawOrLabeledValue(item, LABEL, projected);
    }

    getCustomKeybinds(item?: WidgetItem): CustomKeybind[] {
        return [getUsageDirectionKeybind(item)];
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
    supportsNumberFormat(): boolean { return true; }
}
