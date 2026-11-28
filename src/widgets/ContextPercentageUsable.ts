import type { RenderContext } from '../types/RenderContext';
import {
    getAutoCompactConfig,
    resolveClaudeConfigCwd
} from '../utils/claude-settings';
import { getContextWindowMetrics } from '../utils/context-window';
import {
    getContextConfig,
    getModelContextIdentifier
} from '../utils/model-context';

import { ContextPercentageWidgetBase } from './shared/context-percentage-widget-base';

export class ContextPercentageUsableWidget extends ContextPercentageWidgetBase {
    protected readonly labelPrefix = 'Ctx(u)';
    protected readonly previewUsedPercent = 11.6;

    getDefaultColor(): string { return 'green'; }
    getDescription(): string { return 'Shows used or remaining context against an estimated compaction budget.\nHonors Claude Code compaction settings and environment overrides; defaults to an 80% estimate.'; }
    getDetails(): string { return 'Context length as a share of the usable window, estimated from Claude Code\'s compaction settings and defaulting to 80% of the full window, which is roughly where it auto-compacts. Near 100% a compaction is close: it replaces the history with a summary and can drop details, so running /compact yourself at a good stopping point keeps that under your control.'; }
    getDisplayName(): string { return 'Context % (usable)'; }

    protected getUsedPercentage(context: RenderContext): number | null {
        const modelIdentifier = getModelContextIdentifier(context.data?.model);
        const contextWindowMetrics = getContextWindowMetrics(context.data);
        const autoCompact = getAutoCompactConfig(resolveClaudeConfigCwd(context));
        const contextConfig = getContextConfig(modelIdentifier, contextWindowMetrics.windowSize, autoCompact);
        const contextLength = contextWindowMetrics.contextLengthTokens ?? context.tokenMetrics?.contextLength ?? null;
        return contextLength === null ? null : Math.min(100, (contextLength / contextConfig.usableTokens) * 100);
    }
}
