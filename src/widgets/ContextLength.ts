import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    ThresholdStop,
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';
import { getContextWindowContextLengthTokens } from '../utils/context-window';
import { resolveNumberFormat } from '../utils/number-format';
import { formatTokens } from '../utils/renderer';

import { formatRawOrLabeledValue } from './shared/raw-or-labeled';

const LABEL = 'Ctx: ';
const PREVIEW_TOKENS = 18600;

export class ContextLengthWidget implements Widget {
    getDefaultColor(): string { return 'brightBlack'; }
    getDescription(): string { return 'Shows the current context window size in tokens'; }
    getDetails(): string { return 'Tokens Claude is holding in context right now: system prompt, tools, conversation history and file contents sent with the latest request. It grows every turn until a compaction or /clear, and each turn gets slower and costlier as it does.'; }
    getDisplayName(): string { return 'Context Length'; }
    getCategory(): string { return 'Context'; }
    getLabelPrefix(): string { return LABEL; }
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return { displayText: this.getDisplayName() };
    }

    // The context length in tokens: Claude Code's figure, else the transcript's
    getNumericValue(context: RenderContext, _item: WidgetItem): number | null {
        if (context.isPreview) {
            return PREVIEW_TOKENS;
        }
        return getContextWindowContextLengthTokens(context.data) ?? context.tokenMetrics?.contextLength ?? null;
    }

    getThresholdPreset(_item: WidgetItem): ThresholdStop[] {
        return [];
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const tokens = this.getNumericValue(context, item);
        if (tokens === null) {
            return null;
        }
        return formatRawOrLabeledValue(item, this.getLabelPrefix(), formatTokens(tokens, resolveNumberFormat('token', item, settings)));
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
    supportsNumberFormat(): boolean { return true; }
}
