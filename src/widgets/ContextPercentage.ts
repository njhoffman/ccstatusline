import type { RenderContext } from '../types/RenderContext';
import { calculateContextPercentageMetrics } from '../utils/context-percentage';

import { ContextPercentageWidgetBase } from './shared/context-percentage-widget-base';

export class ContextPercentageWidget extends ContextPercentageWidgetBase {
    protected readonly labelPrefix = 'Ctx';
    protected readonly previewUsedPercent = 9.3;

    getDefaultColor(): string { return 'blue'; }
    getDescription(): string { return 'Shows percentage of context window used or remaining'; }
    getDetails(): string { return 'Context length as a share of the full window. Claude Code auto-compacts before the window is completely full, so this reads low as a warning; Context % (usable) shows how close the next compaction is.'; }
    getDisplayName(): string { return 'Context %'; }

    protected getUsedPercentage(context: RenderContext): number | null {
        return calculateContextPercentageMetrics(context)?.usedPercentage ?? null;
    }
}
