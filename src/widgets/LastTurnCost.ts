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
    formatCost,
    resolveNumberFormat
} from '../utils/number-format';
import type { TurnCostResult } from '../utils/turn-cost';

import {
    isMetadataFlagEnabled,
    toggleMetadataFlag
} from './shared/metadata';
import { formatRawOrLabeledValue } from './shared/raw-or-labeled';

const LABEL = 'Turn: ';
const HIDE_AVERAGE_KEY = 'hideAverage';
const TOGGLE_AVERAGE_ACTION = 'toggle-average';

const PREVIEW_COST: TurnCostResult = { turnCost: 0.42, averageCost: 0.18 };

function showsAverage(item: WidgetItem): boolean {
    return !isMetadataFlagEnabled(item, HIDE_AVERAGE_KEY);
}

export class LastTurnCostWidget implements Widget {
    getDefaultColor(): string { return 'green'; }
    getDescription(): string { return 'Shows the latest turn\'s cost next to the session\'s average per turn'; }
    getDetails(): string { return 'What the latest user turn cost so far, from your prompt through every request Claude made for it, next to the session cost averaged over its turns, so an expensive turn (a big cache write after a pause) stands out. It is worked out from the session total Claude Code reports at each render, so a turn that started before the widget was shown, or before a session was resumed, shows nothing until the next prompt.'; }
    getDisplayName(): string { return 'Last Turn Cost'; }
    getCategory(): string { return 'Session'; }
    getLabelPrefix(): string { return LABEL; }
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return {
            displayText: this.getDisplayName(),
            modifierText: showsAverage(item) ? undefined : '(no average)'
        };
    }

    getCustomKeybinds(item?: WidgetItem): CustomKeybind[] {
        const label = item && !showsAverage(item) ? '(a)verage: show' : '(a)verage: hide';
        return [{ key: 'a', label, action: TOGGLE_AVERAGE_ACTION }];
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        return action === TOGGLE_AVERAGE_ACTION ? toggleMetadataFlag(item, HIDE_AVERAGE_KEY) : null;
    }

    // The turn's cost in dollars, not the average beside it
    getNumericValue(context: RenderContext, _item: WidgetItem): number | null {
        const result = context.isPreview ? PREVIEW_COST : context.turnCost;
        return result?.turnCost ?? null;
    }

    getThresholdPreset(_item: WidgetItem): ThresholdStop[] {
        return [];
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const result = context.isPreview ? PREVIEW_COST : context.turnCost;
        const turnCost = this.getNumericValue(context, item);
        if (turnCost === null) {
            return null;
        }

        const format = resolveNumberFormat('cost', item, settings);
        const turn = formatCost(turnCost, format);
        const averageCost = result?.averageCost ?? null;
        if (item.rawValue || !showsAverage(item) || averageCost === null) {
            return formatRawOrLabeledValue(item, LABEL, turn);
        }

        return formatRawOrLabeledValue(item, LABEL, `${turn} (avg ${formatCost(averageCost, format)})`);
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
    supportsNumberFormat(): boolean { return true; }
}
