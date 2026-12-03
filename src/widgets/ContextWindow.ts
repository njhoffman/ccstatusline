import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    ThresholdStop,
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';
import { getContextWindowSize } from '../utils/context-window';
import {
    getContextConfig,
    getModelContextIdentifier
} from '../utils/model-context';
import { resolveNumberFormat } from '../utils/number-format';
import { formatTokens } from '../utils/renderer';

import { formatRawOrLabeledValue } from './shared/raw-or-labeled';

const LABEL = 'Win: ';
const PREVIEW_TOKENS = 200000;

export class ContextWindowWidget implements Widget {
    getDefaultColor(): string { return 'brightBlack'; }
    getDescription(): string { return 'Shows the total context window size for the current model'; }
    getDetails(): string { return 'The most tokens the current model can hold in one conversation (200k for most models, 1M for long-context ones). It is the ceiling the other context widgets measure against, and switching models can change it.'; }
    getDisplayName(): string { return 'Context Window'; }
    getCategory(): string { return 'Context'; }
    getLabelPrefix(): string { return LABEL; }
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return { displayText: this.getDisplayName() };
    }

    // The window size in tokens
    getNumericValue(context: RenderContext, _item: WidgetItem): number | null {
        if (context.isPreview) {
            return PREVIEW_TOKENS;
        }

        const modelIdentifier = getModelContextIdentifier(context.data?.model);
        const total = getContextConfig(modelIdentifier, getContextWindowSize(context.data)).maxTokens;
        return total > 0 ? total : null;
    }

    getThresholdPreset(_item: WidgetItem): ThresholdStop[] {
        return [];
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const total = this.getNumericValue(context, item);
        if (total === null) {
            return null;
        }

        return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatTokens(total, resolveNumberFormat('token', item, settings)));
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
    supportsNumberFormat(): boolean { return true; }
}
