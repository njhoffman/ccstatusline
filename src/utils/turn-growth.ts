import { isCompactBoundary } from './compaction';
import {
    contextLengthFromUsageTokens,
    parseUsageTokens,
    type UsageTokenObject
} from './context-window';

// How much the context grows per user turn: from one prompt to the next,
// including every tool call Claude makes in between. The context at a turn's
// end is the newest main-chain request's context, so a turn's growth is the
// difference between the context when it ended and when the turn before it
// ended. A compaction starts the history over.

interface TurnRecord {
    type?: unknown;
    isSidechain?: unknown;
    isMeta?: unknown;
    isCompactSummary?: unknown;
    isApiErrorMessage?: unknown;
    origin?: unknown;
    message?: {
        content?: unknown;
        usage?: UsageTokenObject;
        stop_reason?: unknown;
    };
}

// User rows that send nothing to the model: the marker an interrupted request
// leaves, and the bookkeeping rows of local slash commands (as in Cache Timer)
const INTERRUPT_MARKER_PREFIX = '[Request interrupted by user';
const LOCAL_COMMAND_PREFIXES = ['<command-name>', '<local-command-stdout>', '<local-command-stderr>', '<local-command-caveat>'];
// Background task events reach the model as user rows too
const TASK_NOTIFICATION_PREFIX = '<task-notification>';

function promptText(content: unknown): string | null {
    if (typeof content === 'string') {
        return content;
    }
    if (!Array.isArray(content)) {
        return null;
    }

    const blocks = content as { type?: unknown; text?: unknown }[];
    // Tool results come back as user rows too, but continue the turn
    if (blocks.some(block => block.type === 'tool_result')) {
        return null;
    }
    return blocks
        .filter(block => block.type === 'text' && typeof block.text === 'string')
        .map(block => block.text as string)
        .join('');
}

/** Whether a transcript record is a prompt that starts a user turn. */
export function isUserPrompt(record: TurnRecord): boolean {
    if (record.type !== 'user' || record.isSidechain === true || record.isMeta === true || record.isCompactSummary === true) {
        return false;
    }

    const text = promptText(record.message?.content);
    if (text === null) {
        return false;
    }

    // Newer transcripts say who sent the row: a person, a background task
    // notification or another session. Only a person starts a turn; the rest
    // runs on in the turn they arrive in.
    const origin = record.origin as { kind?: unknown } | null | undefined;
    if (typeof origin?.kind === 'string' && origin.kind !== 'human') {
        return false;
    }

    const trimmed = text.trimStart();
    return !trimmed.startsWith(INTERRUPT_MARKER_PREFIX)
        && !trimmed.startsWith(TASK_NOTIFICATION_PREFIX)
        && !LOCAL_COMMAND_PREFIXES.some(prefix => trimmed.startsWith(prefix));
}

export interface TurnGrowthState {
    // The context when each finished turn since the last compaction ended
    turnEnds: number[];
    // The newest main-chain request's context in the current turn
    currentContext: number | null;
    turnOpen: boolean;
    // Whether the open turn has made a request yet; one that hasn't (an
    // interrupt before any response) runs on into the next prompt
    turnHasRequest: boolean;
    lastStopReason: unknown;
}

export function createTurnGrowthState(): TurnGrowthState {
    return { turnEnds: [], currentContext: null, turnOpen: false, turnHasRequest: false, lastStopReason: null };
}

export function collectTurnGrowthRecord(state: TurnGrowthState, record: TurnRecord | null): void {
    if (!record) {
        return;
    }

    if (isCompactBoundary(record)) {
        state.turnEnds = [];
        state.currentContext = null;
        state.turnOpen = false;
        state.turnHasRequest = false;
        return;
    }

    if (isUserPrompt(record)) {
        // The prompt ends the turn before it
        if (state.turnOpen && state.turnHasRequest && state.currentContext !== null) {
            state.turnEnds.push(state.currentContext);
            state.turnHasRequest = false;
        }
        state.turnOpen = true;
        return;
    }

    const usage = record.message?.usage;
    if (record.type === 'assistant' && usage && record.isSidechain !== true && record.isApiErrorMessage !== true) {
        const contextLength = contextLengthFromUsageTokens(parseUsageTokens(usage));
        // All-zero usage is a request that reported none yet
        if (contextLength > 0) {
            state.currentContext = contextLength;
            state.turnHasRequest = true;
            state.lastStopReason = record.message?.stop_reason;
        }
    }
}

/**
 * Each finished turn's context growth since the last compaction, oldest first.
 * The newest turn counts once Claude has finished answering it.
 */
export function finishTurnGrowth(state: TurnGrowthState): number[] {
    const ends = [...state.turnEnds];
    if (state.turnOpen && state.turnHasRequest && state.currentContext !== null && state.lastStopReason === 'end_turn') {
        ends.push(state.currentContext);
    }

    const growths: number[] = [];
    for (let index = 1; index < ends.length; index++) {
        const previous = ends[index - 1];
        const current = ends[index];
        if (previous !== undefined && current !== undefined) {
            growths.push(current - previous);
        }
    }
    return growths;
}

export function median(values: number[]): number | null {
    if (values.length === 0) {
        return null;
    }

    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    const upper = sorted[middle] ?? 0;
    return sorted.length % 2 === 1 ? upper : ((sorted[middle - 1] ?? upper) + upper) / 2;
}
