import type { RenderContext } from '../../types/RenderContext';
import type { Settings } from '../../types/Settings';
import type {
    CustomKeybind,
    ThresholdStop,
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../../types/Widget';
import {
    formatPercent,
    resolveNumberFormat
} from '../../utils/number-format';
import { getPercentPreset } from '../../utils/threshold-colors';

import {
    getContextInverseModifierText,
    handleContextInverseAction,
    isContextInverse
} from './context-inverse';
import {
    cycleContextSliderMode,
    getContextSliderKeybinds,
    getContextSliderMode,
    getContextSliderModifierText,
    renderContextSlider
} from './context-slider';
import { formatRawOrLabeledValue } from './raw-or-labeled';

// Context % and Context % (usable) differ only in their name, color, label, preview
// sample and how they measure the used share of the context window
export abstract class ContextPercentageWidgetBase implements Widget {
    abstract getDefaultColor(): string;
    abstract getDescription(): string;
    abstract getDisplayName(): string;

    // Shown before "Used: " or "Left: ", e.g. "Ctx"
    protected abstract readonly labelPrefix: string;
    // The used percentage the TUI preview shows
    protected abstract readonly previewUsedPercent: number;
    // The used percentage, or null without the data to measure it
    protected abstract getUsedPercentage(context: RenderContext): number | null;

    getCategory(): string { return 'Context'; }

    // "Ctx Used: " or "Ctx Left: ", by which way the widget counts
    getLabelPrefix(item: WidgetItem): string {
        return `${this.labelPrefix} ${isContextInverse(item) ? 'Left' : 'Used'}: `;
    }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        const modifiers = [
            getContextInverseModifierText(item),
            getContextSliderModifierText(item)
        ].filter((m): m is string => m !== undefined);

        return {
            displayText: this.getDisplayName(),
            modifierText: modifiers.length > 0 ? `(${modifiers.map(m => m.replace(/^\(|\)$/g, '')).join(', ')})` : undefined
        };
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        if (action === 'toggle-slider') {
            return cycleContextSliderMode(item);
        }
        return handleContextInverseAction(action, item);
    }

    // The percentage shown: used, or left when inverse; the preview's sample in preview
    private getDisplayPercentage(item: WidgetItem, context: RenderContext): number | null {
        const usedPercentage = context.isPreview ? this.previewUsedPercent : this.getUsedPercentage(context);
        if (usedPercentage === null) {
            return null;
        }
        return isContextInverse(item) ? 100 - usedPercentage : usedPercentage;
    }

    getNumericValue(context: RenderContext, item: WidgetItem): number | null {
        return this.getDisplayPercentage(item, context);
    }

    getThresholdPreset(item: WidgetItem): ThresholdStop[] {
        return getPercentPreset(isContextInverse(item));
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const displayPercentage = this.getDisplayPercentage(item, context);
        if (displayPercentage === null) {
            return null;
        }

        const format = resolveNumberFormat('percent', item, settings);
        const sliderResult = renderContextSlider(getContextSliderMode(item), displayPercentage, { item, settings, context }, format);
        return formatRawOrLabeledValue(item, this.getLabelPrefix(item), sliderResult ?? formatPercent(displayPercentage, format));
    }

    getCustomKeybinds(item?: WidgetItem): CustomKeybind[] {
        return [
            { key: 'u', label: '(u)sed/remaining', action: 'toggle-inverse' },
            ...getContextSliderKeybinds()
        ];
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
    hasProgressBar(): boolean { return true; }
    // Bars color their gradient and shimmer cells themselves
    colorsOnlyItsRuns(item: WidgetItem): boolean { return getContextSliderMode(item) !== 'none'; }
    supportsNumberFormat(): boolean { return true; }
}
