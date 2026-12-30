import chalk from 'chalk';
import { format } from 'node:util';

import type { SkillsMetrics } from './types';
import type { RenderContext } from './types/RenderContext';
import type { StatusJSON } from './types/StatusJSON';
import { StatusJSONSchema } from './types/StatusJSON';
import {
    getVisibleText,
    replaceSpacesForOutput
} from './utils/ansi';
import { prefetchClaudeStatusIfNeeded } from './utils/claude-service-status';
import { updateColorMap } from './utils/colors';
import { ZERO_COMPACTION_STATS } from './utils/compaction';
import {
    getConfigLoadError,
    getConfigLoadIssuePath,
    loadSettings,
    saveSettings
} from './utils/config';
import { handleHookInput } from './utils/hook-handler';
import { getTranscriptAnalysis } from './utils/jsonl';
import { advanceGlobalPowerlineThemeIndex } from './utils/powerline-theme-index';
import { markPhase } from './utils/profile';
import {
    getRenderDeadline,
    isSlowWidget
} from './utils/render-budget';
import {
    buildConfigWarningBadge,
    calculateMaxWidthsFromPreRendered,
    countPowerlineStartCapSlots,
    preRenderAllWidgets,
    renderStatusLine
} from './utils/renderer';
import { advanceGlobalSeparatorIndex } from './utils/separator-index';
import { computeSessionForecastIfNeeded } from './utils/session-forecast-prefetch';
import { getDefaultSessionUsageHistoryDeps } from './utils/session-usage-history';
import { getSkillsMetrics } from './utils/skills';
import {
    getWidgetSpeedWindowSeconds,
    isWidgetSpeedWindowEnabled
} from './utils/speed-window';
import { getTerminalWidth } from './utils/terminal';
import { sanitizeTerminalText } from './utils/terminal-sanitize';
import { applyThresholdColors } from './utils/threshold-colors';
import { updateTurnCost } from './utils/turn-cost';
import { fetchAccountEmail } from './utils/usage';
import { prefetchUsageDataIfNeeded } from './utils/usage-prefetch';
import { startUsageRefresh } from './utils/usage-refresh';
import { rollOverResetWindows } from './utils/usage-windows';
import { loadWidgetOutputs } from './utils/widget-refresh';
import { applyWidgetWidths } from './utils/widget-width';

// Piped mode: the status line for one status JSON from Claude Code. The
// entry runs it once per process; the render server runs it for each request.

function hasSessionDurationInStatusJson(data: StatusJSON): boolean {
    const durationMs = data.cost?.total_duration_ms;
    return typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs >= 0;
}

const DISPATCHABLE_HOOK_EVENT_NAMES = new Set(['PreToolUse', 'UserPromptSubmit']);

// syncWidgetHooks() builds the configured hook command as `${statusCommand} --hook`.
// When statusCommand is itself a wrapped command (e.g. `bash -c '... ccstatusline'`),
// that concatenation puts --hook outside the wrapper's quotes, so when Claude Code
// executes the already-malformed configured command, the flag never reaches this
// process's argv and the hook payload arrives on the piped-input path instead.
// StatusJSONSchema is a looseObject that accepts this shape too, so without this
// check the hook JSON would render as (garbled) status output.
function isDispatchableHookPayload(data: unknown): boolean {
    if (typeof data !== 'object' || data === null) {
        return false;
    }
    const { hook_event_name: hookEventName, session_id: sessionId } = data as Record<string, unknown>;
    return typeof hookEventName === 'string'
        && DISPATCHABLE_HOOK_EVENT_NAMES.has(hookEventName)
        && typeof sessionId === 'string'
        && sessionId.length > 0;
}

async function renderMultipleLines(data: StatusJSON, rawData: Record<string, unknown>, out: (line: string) => void) {
    const settings = await loadSettings();
    const configError = getConfigLoadError();
    const configIssuePath = getConfigLoadIssuePath();
    markPhase('settings');

    // Set global chalk level based on settings
    chalk.level = settings.colorLevel;

    // Update color map after setting chalk level
    updateColorMap();

    // Get all lines to render
    const lines = settings.lines;

    // Check if session clock is needed
    const hasSessionClock = lines.some(line => line.some(item => item.type === 'session-clock'));

    const speedWidgetTypes = new Set(['output-speed', 'input-speed', 'total-speed']);
    const hasSpeedItems = lines.some(line => line.some(item => speedWidgetTypes.has(item.type)));
    const hasCompactionWidget = lines.some(line => line.some(item => item.type === 'compaction-counter'));
    const hasThinkingEffortWidget = lines.some(line => line.some(item => item.type === 'thinking-effort'));
    const hasSessionNameWidget = lines.some(line => line.some(item => item.type === 'session-name'));
    const hasTurnsWidget = lines.some(line => line.some(item => item.type === 'turns-until-compaction'));
    const hasTurnCostWidget = lines.some(line => line.some(item => item.type === 'last-turn-cost'));
    const hasToolUsageWidget = lines.some(line => line.some(item => item.type === 'tool-usage-summary'));
    const hasAccountEmailWidget = lines.some(line => line.some(item => item.type === 'claude-account-email'));
    const needsTranscriptThinkingEffort = hasThinkingEffortWidget
        && (!data.effort || !('level' in data.effort));
    const requestedSpeedWindows = new Set<number>();
    for (const line of lines) {
        for (const item of line) {
            if (speedWidgetTypes.has(item.type) && isWidgetSpeedWindowEnabled(item)) {
                requestedSpeedWindows.add(getWidgetSpeedWindowSeconds(item));
            }
        }
    }

    const transcriptAnalysisPromise = data.transcript_path
        ? getTranscriptAnalysis(data.transcript_path, {
            includeSessionDuration: hasSessionClock && !hasSessionDurationInStatusJson(data),
            includeSpeedMetrics: hasSpeedItems,
            includeSubagents: true,
            speedWindowSeconds: Array.from(requestedSpeedWindows),
            includeCompactionStats: hasCompactionWidget,
            includeThinkingEffort: needsTranscriptThinkingEffort,
            includeSessionName: hasSessionNameWidget,
            includeTurnGrowth: hasTurnsWidget,
            includeTurnCount: hasTurnCostWidget,
            includeToolCounts: hasToolUsageWidget,
            incremental: {}
        })
        : Promise.resolve(null);
    const [transcriptAnalysis, usageData, claudeStatusData, accountEmail] = await Promise.all([
        transcriptAnalysisPromise,
        // A window whose reset has passed reads 0% until new numbers arrive
        prefetchUsageDataIfNeeded(lines, data).then(fetched => rollOverResetWindows(fetched)),
        prefetchClaudeStatusIfNeeded(lines),
        hasAccountEmailWidget ? fetchAccountEmail({ refreshInBackground: startUsageRefresh }) : Promise.resolve(undefined)
    ]);
    const sessionForecast = computeSessionForecastIfNeeded(lines, usageData, getDefaultSessionUsageHistoryDeps(data, usageData));
    markPhase('data');

    const tokenMetrics = transcriptAnalysis?.tokenMetrics ?? null;
    const sessionDuration = transcriptAnalysis?.sessionDuration ?? null;
    const speedMetrics = transcriptAnalysis?.speedMetricsCollection?.sessionAverage ?? null;
    const windowedSpeedMetrics = transcriptAnalysis?.speedMetricsCollection?.windowed ?? null;

    let skillsMetrics: SkillsMetrics | null = null;
    if (data.session_id) {
        skillsMetrics = getSkillsMetrics(data.session_id);
    }

    const turnCount = transcriptAnalysis?.turnCount;
    const sessionCost = data.cost?.total_cost_usd;
    const turnCost = hasTurnCostWidget && turnCount && data.session_id && sessionCost !== undefined
        ? updateTurnCost({ sessionId: data.session_id, turns: turnCount, sessionCost })
        : null;

    const compactionData = hasCompactionWidget
        ? (transcriptAnalysis?.compactionData ?? ZERO_COMPACTION_STATS)
        : null;

    // Create render context
    const context: RenderContext = {
        data,
        rawData,
        tokenMetrics,
        speedMetrics,
        windowedSpeedMetrics,
        usageData,
        sessionForecast,
        claudeStatusData,
        accountEmail,
        sessionDuration,
        transcriptSessionName: hasSessionNameWidget
            ? (transcriptAnalysis?.sessionName ?? null)
            : undefined,
        transcriptThinkingEffort: needsTranscriptThinkingEffort
            ? (transcriptAnalysis?.thinkingEffort ?? null)
            : undefined,
        skillsMetrics,
        compactionData,
        turnGrowths: hasTurnsWidget ? (transcriptAnalysis?.turnGrowths ?? []) : undefined,
        turnCost: hasTurnCostWidget ? turnCost : undefined,
        toolCounts: hasToolUsageWidget ? (transcriptAnalysis?.toolCounts ?? null) : undefined,
        terminalWidth: getTerminalWidth({
            sessionId: data.session_id,
            ttlSeconds: settings.terminalWidthCacheTtlSeconds
        }),
        isPreview: false,
        minimalist: settings.minimalistMode,
        gitCacheTtlSeconds: settings.gitCacheTtlSeconds,
        customCommandCacheTtlSeconds: settings.customCommandCacheTtlSeconds,
        gitReviewNeedsChecks: lines.some(line => line.some(item => item.type === 'git-ci-status')),
        widgetOutputs: loadWidgetOutputs({
            sessionId: data.session_id,
            settings,
            now: Date.now(),
            transcriptPath: data.transcript_path,
            // A served render keeps its slow widgets' last outputs, to show when its client can't wait
            keepLast: getRenderDeadline() === null ? undefined : item => isSlowWidget(item.type)
        }) ?? undefined
    };

    markPhase('context');
    // Items with threshold colors take the color their number calls for
    const renderLines = applyThresholdColors(lines, settings, context);

    // Always pre-render all widgets once (for efficiency)
    const preRenderedLines = preRenderAllWidgets(renderLines, settings, context);
    context.widgetOutputs?.save();
    applyWidgetWidths(preRenderedLines, { sessionId: data.session_id, holdMs: settings.stickyWidthSeconds * 1000 });
    const preCalculatedMaxWidths = calculateMaxWidthsFromPreRendered(preRenderedLines, settings);
    markPhase('widgets');

    // Render each line using pre-rendered content
    let globalSeparatorIndex = 0;
    let globalPowerlineThemeIndex = 0;
    let globalPowerlineStartCapIndex = 0;
    let configBadgePrepended = false;
    for (let i = 0; i < renderLines.length; i++) {
        const lineItems = renderLines[i];
        if (lineItems && lineItems.length > 0) {
            const preRenderedWidgets = preRenderedLines[i] ?? [];
            const lineContext = {
                ...context,
                lineIndex: i,
                globalSeparatorIndex,
                globalPowerlineThemeIndex,
                globalPowerlineStartCapIndex
            };
            let line = renderStatusLine(lineItems, settings, lineContext, preRenderedWidgets, preCalculatedMaxWidths);

            // Only output the line if it has content (not just ANSI codes)
            // Strip ANSI codes to check if there's actual text
            const strippedLine = getVisibleText(line).trim();
            if (strippedLine.length > 0) {
                if (configError && !configBadgePrepended) {
                    line = `${buildConfigWarningBadge(settings.colorLevel, configIssuePath)} | ${line}`;
                    configBadgePrepended = true;
                }

                // Replace spaces with characters VS Code won't trim (see replaceSpacesForOutput)
                // The renderer's own output is colors and links; this is the last
                // stop before the terminal for anything else (separators, settings)
                let outputLine = replaceSpacesForOutput(sanitizeTerminalText(line));

                // Add reset code at the beginning to override Claude Code's dim setting
                outputLine = '\x1b[0m' + outputLine;
                out(outputLine);

                globalSeparatorIndex = advanceGlobalSeparatorIndex(globalSeparatorIndex, lineItems, preRenderedWidgets);
                if (settings.powerline.enabled) {
                    globalPowerlineStartCapIndex += countPowerlineStartCapSlots(lineItems, preRenderedWidgets);
                }
                if (settings.powerline.enabled && settings.powerline.continueThemeAcrossLines) {
                    globalPowerlineThemeIndex = advanceGlobalPowerlineThemeIndex(globalPowerlineThemeIndex, preRenderedWidgets);
                }
            }
        }
    }

    markPhase('layout');

    // Defensive fallback: if no content line was emitted, ensure the warning is not lost
    if (configError && !configBadgePrepended) {
        out('\x1b[0m' + replaceSpacesForOutput(buildConfigWarningBadge(settings.colorLevel, configIssuePath)));
    }

    // Check if there's an update message to display
    if (settings.updatemessage?.message
        && settings.updatemessage.message.trim() !== ''
        && settings.updatemessage.remaining
        && settings.updatemessage.remaining > 0) {
        // Display the message
        out(sanitizeTerminalText(settings.updatemessage.message));

        // Decrement the remaining count
        const newRemaining = settings.updatemessage.remaining - 1;

        // Update or remove the updatemessage
        if (newRemaining <= 0) {
            // Remove the entire updatemessage block
            const { updatemessage, ...newSettings } = settings;
            await saveSettings(newSettings);
        } else {
            // Update the remaining count
            await saveSettings({
                ...settings,
                updatemessage: {
                    ...settings.updatemessage,
                    remaining: newRemaining
                }
            });
        }
    }
}

export interface PipedResult {
    stdout: string;
    stderr: string;
    // The exit status a process would end with
    code: number;
}

/** Renders the status line for the status JSON Claude Code piped in, as text to write. */
export async function runPiped(input: string): Promise<PipedResult> {
    const stdout: string[] = [];
    const fail = (...message: unknown[]): PipedResult => ({ stdout: '', stderr: `${format(...message)}\n`, code: 1 });

    if (input.trim() === '') {
        return fail('No input received');
    }

    try {
        const parsed: unknown = JSON.parse(input);

        // A wrapped statusLine command may have dropped --hook before this
        // process saw argv (see isDispatchableHookPayload above). Detect that
        // shape here and dispatch it the same way the explicit --hook mode
        // does, instead of falling through to status validation/rendering.
        if (isDispatchableHookPayload(parsed)) {
            handleHookInput(input);
            return { stdout: '', stderr: '', code: 0 };
        }

        // Widgets read the validated copy; custom commands get the JSON
        // as it arrived. Validation fails for anything but an object.
        const rawData = parsed as Record<string, unknown>;
        const result = StatusJSONSchema.safeParse(rawData);
        if (!result.success) {
            return fail('Invalid status JSON format:', result.error.message);
        }

        markPhase('parse');
        await renderMultipleLines(result.data, rawData, (line) => { stdout.push(`${line}\n`); });
        return { stdout: stdout.join(''), stderr: '', code: 0 };
    } catch (error) {
        return fail('Error parsing JSON:', error);
    }
}
