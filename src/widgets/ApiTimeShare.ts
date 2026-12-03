import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    ThresholdStop,
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';
import {
    formatPercent,
    resolveNumberFormat
} from '../utils/number-format';

import { formatRawOrLabeledValue } from './shared/raw-or-labeled';

const LABEL = 'API: ';
// The share over the first seconds is mostly the first request, so the widget
// waits for a full minute of session time, as Session Cost Rate does
const MIN_DURATION_MS = 60 * 1000;
const PREVIEW_SHARE = 42;

/**
 * The share of the session's clock time spent in API requests, in percent, or
 * null when it isn't known yet. Requests run in parallel (subagents) add up to
 * more API time than clock time, so the share stops at 100.
 */
export function getApiTimeShare(context: RenderContext): number | null {
    const cost = context.data?.cost;
    const apiMs = cost?.total_api_duration_ms;
    const totalMs = cost?.total_duration_ms;
    if (apiMs === undefined || totalMs === undefined || totalMs < MIN_DURATION_MS) {
        return null;
    }

    return Math.min(100, Math.max(0, (apiMs / totalMs) * 100));
}

export class ApiTimeShareWidget implements Widget {
    getDefaultColor(): string { return 'cyan'; }
    getDescription(): string { return 'Shows the share of session time spent waiting on the model (API time / clock time)'; }
    getDetails(): string { return 'The share of the session\'s clock time spent in API requests, from the durations Claude Code reports. A low share means the session mostly waited on you or on tools; a high one, on the model. Parallel requests (subagents) can add up to more API time than clock time, so it stops at 100%. It shows nothing during the first minute.'; }
    getDisplayName(): string { return 'API Time Share'; }
    getCategory(): string { return 'Session'; }
    getLabelPrefix(): string { return LABEL; }
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return { displayText: this.getDisplayName() };
    }

    getNumericValue(context: RenderContext, _item: WidgetItem): number | null {
        return context.isPreview ? PREVIEW_SHARE : getApiTimeShare(context);
    }

    getThresholdPreset(_item: WidgetItem): ThresholdStop[] {
        return [];
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const format = resolveNumberFormat('percent', item, settings);
        const share = this.getNumericValue(context, item);
        if (share === null) {
            return null;
        }

        return formatRawOrLabeledValue(item, LABEL, formatPercent(share, format, 0));
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
    supportsNumberFormat(): boolean { return true; }
}
