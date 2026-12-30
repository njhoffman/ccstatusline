import type {
    BlockMetrics,
    SkillsMetrics
} from '../types';
import type { TurnCostResult } from '../utils/turn-cost';
import type { WidgetOutputs } from '../utils/widget-refresh';

import type { AccountEmailResult } from './AccountEmail';
import type { SessionForecast } from './SessionForecast';
import type { SpeedMetrics } from './SpeedMetrics';
import type { StatusJSON } from './StatusJSON';
import type { TokenMetrics } from './TokenMetrics';

export interface RenderUsageData {
    sessionUsage?: number;
    // API observation accepted in place of an idle session's payload.
    sessionUsageObservedAtMs?: number;
    sessionResetAt?: string;
    weeklyUsage?: number;
    weeklyResetAt?: string;
    weeklySonnetUsage?: number;
    weeklySonnetResetAt?: string;
    weeklyOpusUsage?: number;
    weeklyOpusResetAt?: string;
    fableUsage?: number;
    fableResetAt?: string;
    spendLimitUsage?: number;
    spendLimitUsedUsd?: number;
    spendLimitLimitUsd?: number;
    spendLimitResetAt?: string;
    spendLimitPeriod?: string;
    extraUsageEnabled?: boolean;
    extraUsageLimit?: number;
    extraUsageUsed?: number;
    extraUsageUtilization?: number;
    extraUsageCurrency?: string;
    extraUsageUsedToday?: number;
    apiSessionUsage?: number;
    error?: 'no-credentials' | 'timeout' | 'rate-limited' | 'api-error' | 'parse-error';
}

export interface ClaudeStatusRenderData {
    indicator?: string;
    incidents?: {
        impact: 'minor' | 'major' | 'critical';
        startMs: number;
        endMs: number | null;
    }[];
    error?: boolean;
}

export interface CompactionData {
    count: number;
    byTrigger: { auto: number; manual: number; unknown: number };
    tokensReclaimed: number;
}

export interface RenderContext {
    data?: StatusJSON;
    // Claude Code's JSON as it arrived, for Custom Command's stdin. The
    // validated `data` drops nested fields the schema doesn't list and turns
    // number strings into numbers.
    rawData?: Record<string, unknown>;
    tokenMetrics?: TokenMetrics | null;
    speedMetrics?: SpeedMetrics | null;
    windowedSpeedMetrics?: Record<string, SpeedMetrics> | null;
    usageData?: RenderUsageData | null;
    sessionForecast?: SessionForecast | null;
    claudeStatusData?: ClaudeStatusRenderData | null;
    accountEmail?: AccountEmailResult;  // Email of the account the live OAuth credentials belong to
    sessionDuration?: string | null;
    transcriptSessionName?: string | null;
    transcriptThinkingEffort?: { value: string; known: boolean } | null;
    blockMetrics?: BlockMetrics | null;
    skillsMetrics?: SkillsMetrics | null;
    compactionData?: CompactionData | null;
    // Each finished turn's context growth since the last compaction, from the
    // transcript; set only when a widget needs it
    turnGrowths?: number[] | null;
    // The latest user turn's cost and the session's average per turn; set only
    // when Last Turn Cost is shown
    turnCost?: TurnCostResult | null;
    // Main-conversation tool calls by tool name, from the transcript; set only
    // when Tool Usage Summary is shown
    toolCounts?: Record<string, number> | null;
    terminalWidth?: number | null;
    isPreview?: boolean;
    // The editor preview's count of status line draws for animated bars: set
    // while one animates, so the preview moves as the status line would;
    // without it a preview bar stays still
    previewTicks?: number;
    // Seconds between those draws: a widget on a longer refresh interval of its
    // own renders, and so moves its bar, only every so many of them
    previewDrawSeconds?: number;
    // A width for every bar in the preview, to try one; unset, each keeps its own
    previewBarWidth?: number;
    // Widgets' last outputs, reused until each widget's refresh interval passes
    // (utils/widget-refresh.ts); absent in previews, where every widget renders
    widgetOutputs?: WidgetOutputs;
    minimalist?: boolean;
    gitCacheTtlSeconds?: number;
    customCommandCacheTtlSeconds?: number;
    gitReviewNeedsChecks?: boolean;
    lineIndex?: number;  // Index of the current line being rendered (for theme cycling)
    globalSeparatorIndex?: number;  // Global separator index that continues across lines

    // For git widget thresholds
    gitData?: {
        changedFiles?: number;
        insertions?: number;
        deletions?: number;
    };
    globalPowerlineThemeIndex?: number;  // Global powerline theme index that continues across lines
    globalPowerlineStartCapIndex?: number;  // Global start cap index across powerline flex segments and lines
}
