import * as fs from 'node:fs';
import path from 'node:path';

import type {
    SpeedMetrics,
    TokenMetrics,
    TranscriptLine
} from '../types';
import type { CompactionData } from '../types/RenderContext';

import {
    accumulateCompactionStats,
    createCompactionStats,
    getCompactBoundaryPostTokens,
    isCompactBoundary
} from './compaction';
import {
    contextLengthFromUsageTokens,
    parseUsageTokens,
    type UsageTokens
} from './context-window';
import {
    iterateJsonlLines,
    parseJsonlLine
} from './jsonl-lines';
import {
    getThinkingEffortUpdate,
    type ResolvedThinkingEffort
} from './jsonl-metadata';
import { getSessionNameFromRecord } from './jsonl-session';
import {
    collectToolUseRecord,
    collectTurnCountRecord,
    createToolCountState,
    createTurnCount,
    finishToolCounts,
    type ToolCountState,
    type TurnCount
} from './transcript-activity';
import {
    scanJsonlIncrementally,
    type IncrementalScanOptions
} from './transcript-scan-cache';
import {
    collectTurnGrowthRecord,
    createTurnGrowthState,
    finishTurnGrowth,
    type TurnGrowthState
} from './turn-growth';

export interface SpeedMetricsCollection {
    sessionAverage: SpeedMetrics;
    windowed: Record<string, SpeedMetrics>;
}

export interface TranscriptAnalysisOptions {
    // Resume from the state an earlier render saved, parsing only the lines
    // appended since (see transcript-scan-cache.ts)
    incremental?: IncrementalScanOptions;
    includeSessionDuration?: boolean;
    includeSpeedMetrics?: boolean;
    includeSubagents?: boolean;
    speedWindowSeconds?: number[];
    includeCompactionStats?: boolean;
    includeThinkingEffort?: boolean;
    includeSessionName?: boolean;
    includeTurnGrowth?: boolean;
    includeTurnCount?: boolean;
    includeToolCounts?: boolean;
}

export interface TranscriptAnalysis {
    tokenMetrics: TokenMetrics;
    sessionDuration: string | null;
    speedMetricsCollection: SpeedMetricsCollection | null;
    compactionData: CompactionData | null;
    thinkingEffort: ResolvedThinkingEffort | undefined;
    sessionName: string | null;
    // Each finished turn's context growth since the last compaction
    turnGrowths: number[] | null;
    turnCount: TurnCount | null;
    // Main-conversation tool calls by tool name
    toolCounts: Record<string, number> | null;
}

interface TranscriptScanOptions extends TranscriptAnalysisOptions { includeTokenMetrics?: boolean }

interface TranscriptScanResult {
    tokenMetrics: TokenMetrics | null;
    sessionDuration: string | null;
    speedMetricsCollection: SpeedMetricsCollection | null;
    compactionData: CompactionData | null;
    thinkingEffort: ResolvedThinkingEffort | undefined;
    sessionName: string | null;
    turnGrowths: number[] | null;
    turnCount: TurnCount | null;
    toolCounts: Record<string, number> | null;
}

interface SpeedInterval {
    startMs: number;
    endMs: number;
}

interface SpeedRequest {
    messageId: string | null;
    inputTokens: number;
    outputTokens: number;
    assistantTimestampMs: number | null;
    intervals: SpeedInterval[];
}

interface CollectedSpeedMetrics {
    requests: SpeedRequest[];
    latestTimestampMs: number | null;
}

interface TokenMetricEntry {
    usage: UsageTokens;
    stopReason: string | null | undefined;
    timestampMs: number | null;
    isMainChain: boolean;
    messageId: string | null;
}

interface TokenMetricAccumulator {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheCreationTokens: number;
    mostRecentMainChainUsage: UsageTokens | null;
    mostRecentTimestampMs: number | null;
    mostRecentPostCompactionUsage: UsageTokens | null;
    mostRecentPostCompactionTimestampMs: number | null;
}

interface TokenMetricState {
    metrics: TokenMetricAccumulator;
    hasStopReasonField: boolean;
    countedOutputByMessageId: Map<string, number>;
    lastUsageEntry: TokenMetricEntry | null;
    sawCompactBoundary: boolean;
    boundaryAfterLastUsage: boolean;
    lastCompactBoundaryPostTokens: number | null;
}

function createEmptyTokenMetrics(): TokenMetrics {
    return {
        inputTokens: 0,
        outputTokens: 0,
        cachedTokens: 0,
        cacheReadTokens: 0,
        cacheCreationTokens: 0,
        totalTokens: 0,
        contextLength: 0
    };
}

function createTokenMetricAccumulator(): TokenMetricAccumulator {
    return {
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheCreationTokens: 0,
        mostRecentMainChainUsage: null,
        mostRecentTimestampMs: null,
        mostRecentPostCompactionUsage: null,
        mostRecentPostCompactionTimestampMs: null
    };
}

function resetPostCompactionUsage(accumulator: TokenMetricAccumulator): void {
    accumulator.mostRecentPostCompactionUsage = null;
    accumulator.mostRecentPostCompactionTimestampMs = null;
}

function accumulateTokenMetricEntry(
    accumulator: TokenMetricAccumulator,
    entry: TokenMetricEntry,
    includePostCompactionUsage: boolean
): void {
    const { usage } = entry;
    accumulator.inputTokens += usage.input;
    accumulator.outputTokens += usage.output;
    accumulator.cacheReadTokens += usage.read;
    accumulator.cacheCreationTokens += usage.creation;

    if (!entry.isMainChain || entry.timestampMs === null) {
        return;
    }

    if (accumulator.mostRecentTimestampMs === null || entry.timestampMs > accumulator.mostRecentTimestampMs) {
        accumulator.mostRecentTimestampMs = entry.timestampMs;
        accumulator.mostRecentMainChainUsage = usage;
    }
    if (includePostCompactionUsage
        && (accumulator.mostRecentPostCompactionTimestampMs === null
            || entry.timestampMs > accumulator.mostRecentPostCompactionTimestampMs)) {
        accumulator.mostRecentPostCompactionTimestampMs = entry.timestampMs;
        accumulator.mostRecentPostCompactionUsage = usage;
    }
}

function createTokenMetricState(): TokenMetricState {
    return {
        metrics: createTokenMetricAccumulator(),
        hasStopReasonField: false,
        countedOutputByMessageId: new Map(),
        lastUsageEntry: null,
        sawCompactBoundary: false,
        boundaryAfterLastUsage: false,
        lastCompactBoundaryPostTokens: null
    };
}

// Count each message once even when another response separates its content
// blocks. Keep the maximum output and the first counted context snapshot, as
// consecutive duplicates did; records without an id still count independently.
function accumulateCumulativeTokenEntry(
    state: TokenMetricState,
    entry: TokenMetricEntry,
    includePostCompactionUsage: boolean
): void {
    const previousOutput = entry.messageId === null
        ? undefined
        : state.countedOutputByMessageId.get(entry.messageId);
    if (entry.messageId !== null && previousOutput !== undefined) {
        const outputDelta = entry.usage.output - previousOutput;
        if (outputDelta > 0) {
            state.countedOutputByMessageId.set(entry.messageId, entry.usage.output);
            state.metrics.outputTokens += outputDelta;
        }
        return;
    }

    if (entry.messageId !== null) {
        state.countedOutputByMessageId.set(entry.messageId, entry.usage.output);
    }
    accumulateTokenMetricEntry(state.metrics, entry, includePostCompactionUsage);
}

function collectTokenMetricRecord(state: TokenMetricState, data: TranscriptLine | null, timestampMs: number | null): void {
    const compactBoundary = isCompactBoundary(data);
    if (compactBoundary) {
        state.sawCompactBoundary = true;
        state.boundaryAfterLastUsage = true;
        state.lastCompactBoundaryPostTokens = getCompactBoundaryPostTokens(data);
        resetPostCompactionUsage(state.metrics);
    }

    const message = data?.message;
    const usage = message?.usage;
    if (usage) {
        const rawMessageId = message.id;
        const entry: TokenMetricEntry = {
            usage: parseUsageTokens(usage),
            stopReason: message.stop_reason,
            timestampMs,
            isMainChain: data?.isSidechain !== true && !data?.isApiErrorMessage,
            messageId: typeof rawMessageId === 'string' && rawMessageId.length > 0 ? rawMessageId : null
        };

        const hasStopReason = Object.prototype.hasOwnProperty.call(message, 'stop_reason');
        if (hasStopReason && !state.hasStopReasonField) {
            state.hasStopReasonField = true;
            state.metrics = createTokenMetricAccumulator();
            state.countedOutputByMessageId.clear();
        }
        if (!state.hasStopReasonField || entry.stopReason) {
            accumulateCumulativeTokenEntry(state, entry, !compactBoundary);
        }
        state.lastUsageEntry = entry;
        state.boundaryAfterLastUsage = compactBoundary;
    }
}

function finishTokenMetrics(state: TokenMetricState): TokenMetrics {
    if (state.hasStopReasonField && state.lastUsageEntry?.stopReason === null) {
        accumulateCumulativeTokenEntry(state, state.lastUsageEntry, !state.boundaryAfterLastUsage);
    }

    const contextLengthFromUsage = (usage: UsageTokens | null): number | null => usage
        ? contextLengthFromUsageTokens(usage)
        : null;
    const contextLength = state.sawCompactBoundary
        ? (contextLengthFromUsage(state.metrics.mostRecentPostCompactionUsage) ?? state.lastCompactBoundaryPostTokens ?? 0)
        : (contextLengthFromUsage(state.metrics.mostRecentMainChainUsage) ?? 0);
    const cachedTokens = state.metrics.cacheReadTokens + state.metrics.cacheCreationTokens;

    return {
        inputTokens: state.metrics.inputTokens,
        outputTokens: state.metrics.outputTokens,
        cachedTokens,
        cacheReadTokens: state.metrics.cacheReadTokens,
        cacheCreationTokens: state.metrics.cacheCreationTokens,
        totalTokens: state.metrics.inputTokens + state.metrics.outputTokens + cachedTokens,
        contextLength
    };
}

function collectAgentIds(value: unknown, agentIds: Set<string>) {
    if (!value || typeof value !== 'object') {
        return;
    }

    if (Array.isArray(value)) {
        for (const item of value) {
            collectAgentIds(item, agentIds);
        }
        return;
    }

    for (const [key, nestedValue] of Object.entries(value)) {
        if (key === 'agentId' && typeof nestedValue === 'string' && nestedValue.trim() !== '') {
            agentIds.add(nestedValue);
            continue;
        }

        collectAgentIds(nestedValue, agentIds);
    }
}

function parseTimestampMs(value: string | undefined): number | null {
    if (!value) {
        return null;
    }

    const timestampMs = Date.parse(value);
    return Number.isNaN(timestampMs) ? null : timestampMs;
}

function mergeIntervals(intervals: SpeedInterval[]): SpeedInterval[] {
    if (intervals.length === 0) {
        return [];
    }

    const sorted = intervals
        .slice()
        .sort((a, b) => a.startMs - b.startMs);
    const first = sorted[0];
    if (!first) {
        return [];
    }
    const merged: SpeedInterval[] = [{ ...first }];

    for (let i = 1; i < sorted.length; i++) {
        const current = sorted[i];
        const last = merged[merged.length - 1];
        if (!current || !last) {
            continue;
        }

        if (current.startMs <= last.endMs) {
            last.endMs = Math.max(last.endMs, current.endMs);
        } else {
            merged.push({ ...current });
        }
    }

    return merged;
}

function getIntervalsDurationMs(intervals: SpeedInterval[]): number {
    return intervals.reduce((total, interval) => total + (interval.endMs - interval.startMs), 0);
}

/**
 * Cuts a request down to the part of its time inside the window.
 *
 * A request's tokens are produced across the time its response ran, so one that
 * started before the window produced only some of them inside it. It keeps the
 * share of its tokens that matches the share of that time inside the window: all
 * of its tokens over only the clipped time would overstate the speed. That time
 * is the union of the intervals of the response's records, including those
 * logged before the window; a request without any interval keeps all of its
 * tokens.
 */
function clipRequestToWindow(request: SpeedRequest, window: SpeedInterval): SpeedRequest {
    const responseTime = mergeIntervals(request.intervals);
    const intervals: SpeedInterval[] = [];
    for (const interval of responseTime) {
        const startMs = Math.max(interval.startMs, window.startMs);
        const endMs = Math.min(interval.endMs, window.endMs);
        if (endMs > startMs) {
            intervals.push({ startMs, endMs });
        }
    }

    const fullMs = getIntervalsDurationMs(responseTime);
    if (fullMs === 0) {
        return { ...request, intervals };
    }

    const insideMs = getIntervalsDurationMs(intervals);
    return {
        ...request,
        inputTokens: request.inputTokens * insideMs / fullMs,
        outputTokens: request.outputTokens * insideMs / fullMs,
        intervals
    };
}

function createEmptySpeedMetrics(): SpeedMetrics {
    return {
        totalDurationMs: 0,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        requestCount: 0
    };
}

function normalizeWindowSeconds(value: number | undefined): number | null {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return null;
    }

    const normalized = Math.trunc(value);
    return normalized > 0 ? normalized : null;
}

interface SpeedMetricCollectorState extends CollectedSpeedMetrics {
    lastUserTimestampMs: number | null;
    lastRequest: SpeedRequest | null;
    lastRequestInterval: SpeedInterval | null;
    // Scoped to this transcript, whose row order the interval handling relies on;
    // mergeCollectedSpeedMetrics() folds a response found in several transcripts.
    requestsByMessageId: Map<string, SpeedRequest>;
}

function createSpeedMetricCollector(): SpeedMetricCollectorState {
    return {
        requests: [],
        latestTimestampMs: null,
        lastUserTimestampMs: null,
        lastRequest: null,
        lastRequestInterval: null,
        requestsByMessageId: new Map()
    };
}

function collectSpeedMetricRecord(
    state: SpeedMetricCollectorState,
    data: TranscriptLine | null,
    timestampMs: number | null,
    ignoreSidechain: boolean
): void {
    if (!data || data.isApiErrorMessage || (ignoreSidechain && data.isSidechain === true)) {
        return;
    }

    if (timestampMs !== null && (state.latestTimestampMs === null || timestampMs > state.latestTimestampMs)) {
        state.latestTimestampMs = timestampMs;
    }

    if (data.type === 'user' && timestampMs !== null) {
        state.lastUserTimestampMs = timestampMs;
        return;
    }

    if (data.type !== 'assistant' || !data.message?.usage) {
        return;
    }

    let interval: SpeedInterval | null = null;
    if (timestampMs !== null && state.lastUserTimestampMs !== null && timestampMs > state.lastUserTimestampMs) {
        interval = { startMs: state.lastUserTimestampMs, endMs: timestampMs };
    }

    const usage = parseUsageTokens(data.message.usage);
    const rawMessageId = data.message.id;
    const messageId = typeof rawMessageId === 'string' && rawMessageId.length > 0 ? rawMessageId : null;

    // One API call can be written as several entries sharing a message.id,
    // each repeating the call's input tokens. Count the call once, keeping
    // its largest output count and its latest end time.
    const previous = messageId === null ? undefined : state.requestsByMessageId.get(messageId);
    if (previous) {
        if (state.lastRequest !== previous) {
            state.lastRequestInterval = null;
        }
        previous.inputTokens = usage.input;
        previous.outputTokens = Math.max(previous.outputTokens, usage.output);
        if (timestampMs !== null) {
            previous.assistantTimestampMs = timestampMs;
        }
        if (interval) {
            const lastInterval = state.lastRequestInterval;
            if (lastInterval) {
                lastInterval.startMs = Math.min(lastInterval.startMs, interval.startMs);
                lastInterval.endMs = Math.max(lastInterval.endMs, interval.endMs);
            } else {
                // A nonconsecutive repeat must not turn the intervening idle
                // time into active processing time.
                previous.intervals.push(interval);
                state.lastRequestInterval = interval;
            }
        }
        state.lastRequest = previous;
        return;
    }

    const request: SpeedRequest = {
        messageId,
        inputTokens: usage.input,
        outputTokens: usage.output,
        assistantTimestampMs: timestampMs,
        intervals: interval ? [interval] : []
    };
    state.requests.push(request);
    state.lastRequest = request;
    state.lastRequestInterval = interval;
    if (messageId !== null) {
        state.requestsByMessageId.set(messageId, request);
    }
}

async function collectSpeedMetricsFromFile(filePath: string, ignoreSidechain: boolean): Promise<CollectedSpeedMetrics> {
    const state = createSpeedMetricCollector();
    for await (const line of iterateJsonlLines(filePath)) {
        const data = parseJsonlLine(line) as TranscriptLine | null;
        collectSpeedMetricRecord(state, data, parseTimestampMs(data?.timestamp), ignoreSidechain);
    }

    return state;
}

function foldRepeatedSpeedRequest(previous: SpeedRequest, request: SpeedRequest): void {
    previous.inputTokens = Math.max(previous.inputTokens, request.inputTokens);
    previous.outputTokens = Math.max(previous.outputTokens, request.outputTokens);
    if (request.assistantTimestampMs !== null
        && (previous.assistantTimestampMs === null || request.assistantTimestampMs > previous.assistantTimestampMs)) {
        previous.assistantTimestampMs = request.assistantTimestampMs;
    }
    previous.intervals.push(...request.intervals);
}

// A subagent's transcript holds still once it finishes, and its session's
// draws would otherwise parse it over again
const subagentSpeedCache = new Map<string, { stamp: string; metrics: CollectedSpeedMetrics }>();
const SUBAGENT_SPEED_CACHE_MAX = 500;

async function getSubagentSpeedMetrics(filePath: string): Promise<CollectedSpeedMetrics> {
    // Before the read, so a file that grows meanwhile is read again
    const stats = fs.statSync(filePath);
    const stamp = `${stats.dev}:${stats.ino}:${stats.size}:${stats.mtimeMs}:${stats.ctimeMs}`;
    const cached = subagentSpeedCache.get(filePath);
    if (cached?.stamp === stamp) {
        return cached.metrics;
    }

    const { requests, latestTimestampMs } = await collectSpeedMetricsFromFile(filePath, false);
    const metrics = { requests, latestTimestampMs };
    subagentSpeedCache.delete(filePath);
    subagentSpeedCache.set(filePath, { stamp, metrics });
    if (subagentSpeedCache.size > SUBAGENT_SPEED_CACHE_MAX) {
        const [oldest] = subagentSpeedCache.keys();
        if (oldest !== undefined) {
            subagentSpeedCache.delete(oldest);
        }
    }
    return metrics;
}

function mergeCollectedSpeedMetrics(parts: CollectedSpeedMetrics[]): CollectedSpeedMetrics {
    const requests: SpeedRequest[] = [];
    let latestTimestampMs: number | null = null;
    const requestsByMessageId = new Map<string, { index: number; isCopy: boolean }>();

    for (const part of parts) {
        // One push per request: spreading a long transcript's requests into a
        // single call exceeds the engine's argument limit and throws
        for (const request of part.requests) {
            if (request.messageId === null) {
                requests.push(request);
                continue;
            }

            // A forked subagent's transcript opens with a copy of the response
            // that spawned it, so one API call can appear in several files.
            const seen = requestsByMessageId.get(request.messageId);
            const previous = seen && requests[seen.index];
            if (seen && previous) {
                // The parts may be cached for later draws, so they stay as they are
                const target = seen.isCopy ? previous : { ...previous, intervals: [...previous.intervals] };
                seen.isCopy = true;
                requests[seen.index] = target;
                foldRepeatedSpeedRequest(target, request);
                continue;
            }

            requestsByMessageId.set(request.messageId, { index: requests.length, isCopy: false });
            requests.push(request);
        }

        if (part.latestTimestampMs !== null && (latestTimestampMs === null || part.latestTimestampMs > latestTimestampMs)) {
            latestTimestampMs = part.latestTimestampMs;
        }
    }

    return {
        requests,
        latestTimestampMs
    };
}

function buildSpeedMetrics(
    collected: CollectedSpeedMetrics,
    windowSeconds?: number
): SpeedMetrics {
    const normalizedWindowSeconds = normalizeWindowSeconds(windowSeconds);
    const windowBounds = normalizedWindowSeconds !== null && collected.latestTimestampMs !== null
        ? {
            startMs: collected.latestTimestampMs - (normalizedWindowSeconds * 1000),
            endMs: collected.latestTimestampMs
        }
        : null;
    if (normalizedWindowSeconds !== null && windowBounds === null) {
        return createEmptySpeedMetrics();
    }

    const selectedRequests = windowBounds
        ? collected.requests.filter(request => request.assistantTimestampMs !== null
            && request.assistantTimestampMs >= windowBounds.startMs
            && request.assistantTimestampMs <= windowBounds.endMs
        ).map(request => clipRequestToWindow(request, windowBounds))
        : collected.requests;

    let inputTokens = 0;
    let outputTokens = 0;
    const intervals: SpeedInterval[] = [];

    for (const request of selectedRequests) {
        inputTokens += request.inputTokens;
        outputTokens += request.outputTokens;

        for (const interval of request.intervals) {
            intervals.push(interval);
        }
    }

    const mergedIntervals = mergeIntervals(intervals);
    const totalDurationMs = getIntervalsDurationMs(mergedIntervals);

    return {
        totalDurationMs,
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens,
        requestCount: selectedRequests.length
    };
}

function buildEmptyWindowedMetrics(windowSeconds: number[]): Record<string, SpeedMetrics> {
    const windowed: Record<string, SpeedMetrics> = {};
    for (const window of windowSeconds) {
        windowed[window.toString()] = createEmptySpeedMetrics();
    }
    return windowed;
}

function buildSpeedMetricsCollection(collected: CollectedSpeedMetrics[], windowSeconds: number[]): SpeedMetricsCollection {
    const combined = mergeCollectedSpeedMetrics(collected);
    const windowed: Record<string, SpeedMetrics> = {};
    for (const window of windowSeconds) {
        windowed[window.toString()] = buildSpeedMetrics(combined, window);
    }

    return {
        sessionAverage: buildSpeedMetrics(combined),
        windowed
    };
}

function formatSessionDuration(firstTimestampMs: number | null, lastTimestampMs: number | null): string | null {
    if (firstTimestampMs === null || lastTimestampMs === null) {
        return null;
    }

    const totalMinutes = Math.floor((lastTimestampMs - firstTimestampMs) / (1000 * 60));
    if (totalMinutes < 1) {
        return '<1m';
    }

    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (hours === 0) {
        return `${minutes}m`;
    }
    if (minutes === 0) {
        return `${hours}hr`;
    }
    return `${hours}hr ${minutes}m`;
}

function normalizeSpeedWindows(windowSeconds: number[] | undefined): number[] {
    return Array.from(
        new Set(
            (windowSeconds ?? [])
                .map(window => normalizeWindowSeconds(window))
                .filter((window): window is number => window !== null)
        )
    );
}

function createEmptyScanResult(options: TranscriptScanOptions, speedWindows: number[]): TranscriptScanResult {
    return {
        tokenMetrics: options.includeTokenMetrics ? createEmptyTokenMetrics() : null,
        sessionDuration: null,
        speedMetricsCollection: options.includeSpeedMetrics
            ? {
                sessionAverage: createEmptySpeedMetrics(),
                windowed: buildEmptyWindowedMetrics(speedWindows)
            }
            : null,
        compactionData: options.includeCompactionStats ? createCompactionStats() : null,
        thinkingEffort: undefined,
        sessionName: null,
        turnGrowths: options.includeTurnGrowth ? [] : null,
        turnCount: options.includeTurnCount ? createTurnCount() : null,
        toolCounts: options.includeToolCounts ? {} : null
    };
}

// Everything a scan collects line by line, before the results are worked out
interface ScanState {
    tokenState: TokenMetricState | null;
    speedState: SpeedMetricCollectorState | null;
    compactionData: CompactionData | null;
    turnGrowthState: TurnGrowthState | null;
    turnCount: TurnCount | null;
    toolCountState: ToolCountState | null;
    referencedAgentIds: Set<string> | null;
    firstTimestampMs: number | null;
    lastTimestampMs: number | null;
    thinkingEffort: ResolvedThinkingEffort | undefined;
    sessionName: string | null;
    automaticTitle: string | null;
}

// The saved form of a speed collector: its requests in columns (typed arrays and
// one id list) instead of thousands of small objects, which the V8 serializer
// would walk one by one. The id map is rebuilt from the requests, and the last
// request and its interval, which the collector extends in place, are saved by
// index so they are the same objects again after a load.
interface EncodedSpeedState {
    ids: (string | null)[];
    // inputTokens, outputTokens, assistantTimestampMs (NaN for none) per request
    numbers: Float64Array;
    // Where each request's intervals start in intervals, and one past the last
    intervalOffsets: Uint32Array;
    // startMs, endMs per interval
    intervals: Float64Array;
    latestTimestampMs: number | null;
    lastUserTimestampMs: number | null;
    lastRequestIndex: number;
    lastIntervalIndex: number;
}

interface EncodedTokenState extends Omit<TokenMetricState, 'countedOutputByMessageId'> {
    countedOutputIds: string[];
    countedOutputs: Float64Array;
}

interface EncodedScanState extends Omit<ScanState, 'tokenState' | 'speedState'> {
    tokenState: EncodedTokenState | null;
    speedState: EncodedSpeedState | null;
}

function encodeSpeedState(state: SpeedMetricCollectorState): EncodedSpeedState {
    const { requests } = state;
    const numbers = new Float64Array(requests.length * 3);
    const intervalOffsets = new Uint32Array(requests.length + 1);
    let intervalCount = 0;
    for (const request of requests) {
        intervalCount += request.intervals.length;
    }
    const intervals = new Float64Array(intervalCount * 2);
    let next = 0;
    requests.forEach((request, index) => {
        numbers[index * 3] = request.inputTokens;
        numbers[index * 3 + 1] = request.outputTokens;
        numbers[index * 3 + 2] = request.assistantTimestampMs ?? Number.NaN;
        intervalOffsets[index] = next;
        for (const interval of request.intervals) {
            intervals[next * 2] = interval.startMs;
            intervals[next * 2 + 1] = interval.endMs;
            next++;
        }
    });
    intervalOffsets[requests.length] = next;

    const lastRequestIndex = state.lastRequest ? requests.lastIndexOf(state.lastRequest) : -1;
    const lastInterval = state.lastRequestInterval;
    const lastIntervalIndex = lastInterval && state.lastRequest ? state.lastRequest.intervals.indexOf(lastInterval) : -1;
    return {
        ids: requests.map(request => request.messageId),
        numbers,
        intervalOffsets,
        intervals,
        latestTimestampMs: state.latestTimestampMs,
        lastUserTimestampMs: state.lastUserTimestampMs,
        lastRequestIndex,
        lastIntervalIndex
    };
}

function decodeSpeedState(encoded: EncodedSpeedState): SpeedMetricCollectorState {
    const requests: SpeedRequest[] = [];
    const requestsByMessageId = new Map<string, SpeedRequest>();
    encoded.ids.forEach((messageId, index) => {
        const intervals: SpeedInterval[] = [];
        const end = encoded.intervalOffsets[index + 1] ?? 0;
        for (let at = encoded.intervalOffsets[index] ?? 0; at < end; at++) {
            intervals.push({ startMs: encoded.intervals[at * 2] ?? 0, endMs: encoded.intervals[at * 2 + 1] ?? 0 });
        }
        const timestamp = encoded.numbers[index * 3 + 2] ?? Number.NaN;
        const request: SpeedRequest = {
            messageId,
            inputTokens: encoded.numbers[index * 3] ?? 0,
            outputTokens: encoded.numbers[index * 3 + 1] ?? 0,
            assistantTimestampMs: Number.isNaN(timestamp) ? null : timestamp,
            intervals
        };
        requests.push(request);
        if (messageId !== null) {
            requestsByMessageId.set(messageId, request);
        }
    });

    const lastRequest = requests[encoded.lastRequestIndex] ?? null;
    return {
        requests,
        latestTimestampMs: encoded.latestTimestampMs,
        lastUserTimestampMs: encoded.lastUserTimestampMs,
        lastRequest,
        lastRequestInterval: lastRequest?.intervals[encoded.lastIntervalIndex] ?? null,
        requestsByMessageId
    };
}

function encodeScanState(state: ScanState): EncodedScanState {
    const { tokenState, speedState } = state;
    let encodedTokens: EncodedTokenState | null = null;
    if (tokenState) {
        const { countedOutputByMessageId, ...rest } = tokenState;
        encodedTokens = {
            ...rest,
            countedOutputIds: [...countedOutputByMessageId.keys()],
            countedOutputs: Float64Array.from(countedOutputByMessageId.values())
        };
    }
    return {
        ...state,
        tokenState: encodedTokens,
        speedState: speedState ? encodeSpeedState(speedState) : null
    };
}

function decodeScanState(saved: unknown): ScanState | null {
    try {
        const encoded = saved as EncodedScanState;
        let tokenState: TokenMetricState | null = null;
        if (encoded.tokenState) {
            const { countedOutputIds, countedOutputs, ...rest } = encoded.tokenState;
            tokenState = {
                ...rest,
                countedOutputByMessageId: new Map(countedOutputIds.map((id, index) => [id, countedOutputs[index] ?? 0]))
            };
        }
        return {
            ...encoded,
            tokenState,
            speedState: encoded.speedState ? decodeSpeedState(encoded.speedState) : null
        };
    } catch {
        // Not a state this release saved
        return null;
    }
}

function createScanState(options: TranscriptScanOptions): ScanState {
    return {
        tokenState: options.includeTokenMetrics ? createTokenMetricState() : null,
        speedState: options.includeSpeedMetrics ? createSpeedMetricCollector() : null,
        compactionData: options.includeCompactionStats ? createCompactionStats() : null,
        turnGrowthState: options.includeTurnGrowth ? createTurnGrowthState() : null,
        turnCount: options.includeTurnCount ? createTurnCount() : null,
        toolCountState: options.includeToolCounts ? createToolCountState() : null,
        referencedAgentIds: options.includeSpeedMetrics && options.includeSubagents ? new Set<string>() : null,
        firstTimestampMs: null,
        lastTimestampMs: null,
        thinkingEffort: undefined,
        sessionName: null,
        automaticTitle: null
    };
}

// The options that decide what a scan state holds; a saved state is resumed
// only by a scan with the same ones
function getScanStateKey(options: TranscriptScanOptions): string {
    return JSON.stringify([
        options.includeTokenMetrics === true,
        options.includeSessionDuration === true,
        options.includeSpeedMetrics === true,
        options.includeSubagents === true,
        options.includeCompactionStats === true,
        options.includeThinkingEffort === true,
        options.includeSessionName === true,
        options.includeTurnGrowth === true,
        options.includeTurnCount === true,
        options.includeToolCounts === true
    ]);
}

function collectScanLine(state: ScanState, options: TranscriptScanOptions, line: string): void {
    const data = parseJsonlLine(line) as TranscriptLine | null;
    const needsTimestamp = options.includeSessionDuration === true
        || state.speedState !== null
        || Boolean(data?.message?.usage);
    const timestampMs = needsTimestamp ? parseTimestampMs(data?.timestamp) : null;

    if (state.tokenState) {
        collectTokenMetricRecord(state.tokenState, data, timestampMs);
    }
    if (options.includeSessionDuration && timestampMs !== null) {
        state.firstTimestampMs ??= timestampMs;
        state.lastTimestampMs = timestampMs;
    }
    if (state.speedState) {
        collectSpeedMetricRecord(state.speedState, data, timestampMs, true);
    }
    if (state.referencedAgentIds) {
        collectAgentIds(data, state.referencedAgentIds);
    }
    if (state.compactionData) {
        accumulateCompactionStats(state.compactionData, data);
    }
    if (state.turnGrowthState) {
        collectTurnGrowthRecord(state.turnGrowthState, data);
    }
    if (state.turnCount) {
        collectTurnCountRecord(state.turnCount, data);
    }
    if (state.toolCountState) {
        collectToolUseRecord(state.toolCountState, data);
    }
    if (options.includeThinkingEffort) {
        const update = getThinkingEffortUpdate(data);
        if (update) {
            state.thinkingEffort = update.effort;
        }
    }
    if (options.includeSessionName) {
        state.sessionName = getSessionNameFromRecord(data) ?? state.sessionName;
        state.automaticTitle = getSessionNameFromRecord(data, 'ai-title') ?? state.automaticTitle;
    }
}

async function scanTranscriptFully(transcriptPath: string, options: TranscriptScanOptions): Promise<ScanState> {
    const state = createScanState(options);
    for await (const line of iterateJsonlLines(transcriptPath)) {
        collectScanLine(state, options, line);
    }
    return state;
}

async function scanTranscript(transcriptPath: string, options: TranscriptScanOptions): Promise<TranscriptScanResult> {
    const speedWindows = normalizeSpeedWindows(options.speedWindowSeconds);
    const emptyResult = createEmptyScanResult(options, speedWindows);
    if (!fs.existsSync(transcriptPath)) {
        return emptyResult;
    }

    try {
        const state = options.incremental
            ? scanJsonlIncrementally(transcriptPath, {
                key: getScanStateKey(options),
                create: () => createScanState(options),
                collect: (scanState, line) => { collectScanLine(scanState, options, line); },
                encode: encodeScanState,
                decode: decodeScanState
            }, options.incremental)
            : await scanTranscriptFully(transcriptPath, options);
        const {
            tokenState,
            speedState,
            compactionData,
            turnGrowthState,
            turnCount,
            toolCountState,
            referencedAgentIds,
            firstTimestampMs,
            lastTimestampMs,
            thinkingEffort,
            sessionName,
            automaticTitle
        } = state;

        let speedMetricsCollection: SpeedMetricsCollection | null = null;
        if (speedState) {
            const collected: CollectedSpeedMetrics[] = [speedState];
            if (referencedAgentIds) {
                const subagentPaths = getSubagentTranscriptPaths(transcriptPath, referencedAgentIds);
                const subagentMetrics = await Promise.all(subagentPaths.map(async (subagentPath) => {
                    try {
                        return await getSubagentSpeedMetrics(subagentPath);
                    } catch {
                        return null;
                    }
                }));
                for (const metrics of subagentMetrics) {
                    if (metrics) {
                        collected.push(metrics);
                    }
                }
            }
            speedMetricsCollection = buildSpeedMetricsCollection(collected, speedWindows);
        }

        return {
            tokenMetrics: tokenState ? finishTokenMetrics(tokenState) : null,
            sessionDuration: options.includeSessionDuration
                ? formatSessionDuration(firstTimestampMs, lastTimestampMs)
                : null,
            speedMetricsCollection,
            compactionData,
            thinkingEffort,
            sessionName: sessionName ?? automaticTitle,
            turnGrowths: turnGrowthState ? finishTurnGrowth(turnGrowthState) : null,
            turnCount,
            toolCounts: toolCountState ? finishToolCounts(toolCountState) : null
        };
    } catch {
        return emptyResult;
    }
}

function getSubagentTranscriptPaths(transcriptPath: string, referencedAgentIds: Set<string>): string[] {
    if (referencedAgentIds.size === 0) {
        return [];
    }

    const transcriptDir = path.dirname(transcriptPath);
    const transcriptStem = path.parse(transcriptPath).name;
    const candidateDirs = [
        path.join(transcriptDir, 'subagents'),
        path.join(transcriptDir, transcriptStem, 'subagents')
    ];
    const seenPaths = new Set<string>();
    const matchedPaths: string[] = [];

    for (const subagentsDir of candidateDirs) {
        if (!fs.existsSync(subagentsDir)) {
            continue;
        }

        try {
            const dirEntries = fs.readdirSync(subagentsDir, { withFileTypes: true });
            for (const entry of dirEntries) {
                if (!entry.isFile()) {
                    continue;
                }

                const match = /^agent-(.+)\.jsonl$/.exec(entry.name);
                if (!match?.[1]) {
                    continue;
                }

                if (!referencedAgentIds.has(match[1])) {
                    continue;
                }

                const fullPath = path.join(subagentsDir, entry.name);
                if (seenPaths.has(fullPath)) {
                    continue;
                }

                seenPaths.add(fullPath);
                matchedPaths.push(fullPath);
            }
        } catch {
            continue;
        }
    }

    return matchedPaths;
}

export async function getTranscriptAnalysis(
    transcriptPath: string,
    options: TranscriptAnalysisOptions = {}
): Promise<TranscriptAnalysis> {
    const result = await scanTranscript(transcriptPath, {
        ...options,
        includeTokenMetrics: true
    });

    return {
        tokenMetrics: result.tokenMetrics ?? createEmptyTokenMetrics(),
        sessionDuration: result.sessionDuration,
        speedMetricsCollection: result.speedMetricsCollection,
        compactionData: result.compactionData,
        thinkingEffort: result.thinkingEffort,
        sessionName: result.sessionName,
        turnGrowths: result.turnGrowths,
        turnCount: result.turnCount,
        toolCounts: result.toolCounts
    };
}
