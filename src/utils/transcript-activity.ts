import { isUserPrompt } from './turn-growth';

// What the session has done so far, counted from the main conversation of a
// transcript: the prompts that started user turns, and the tools Claude called.

interface ActivityRecord {
    type?: unknown;
    uuid?: unknown;
    isSidechain?: unknown;
    isMeta?: unknown;
    isCompactSummary?: unknown;
    isApiErrorMessage?: unknown;
    origin?: unknown;
    message?: { content?: unknown };
}

export interface TurnCount {
    // Prompts that started a user turn, across compactions
    count: number;
    // The newest one's record id, which names the current turn
    lastPromptId: string | null;
}

export function createTurnCount(): TurnCount {
    return { count: 0, lastPromptId: null };
}

export function collectTurnCountRecord(state: TurnCount, value: unknown): void {
    const record = value as ActivityRecord | null;
    if (!record || !isUserPrompt(record)) {
        return;
    }

    state.count++;
    state.lastPromptId = typeof record.uuid === 'string' ? record.uuid : `prompt-${state.count}`;
}

export interface ToolCountState {
    // One response is logged as a record per content block, and a rewritten
    // record can repeat a block, so calls are counted once by id
    seenIds: Set<string>;
    counts: Map<string, number>;
}

export function createToolCountState(): ToolCountState {
    return { seenIds: new Set(), counts: new Map() };
}

export function collectToolUseRecord(state: ToolCountState, value: unknown): void {
    const record = value as ActivityRecord | null;
    if (record?.type !== 'assistant' || record.isSidechain === true || record.isApiErrorMessage === true) {
        return;
    }

    const content = record.message?.content;
    if (!Array.isArray(content)) {
        return;
    }

    for (const block of content as { type?: unknown; id?: unknown; name?: unknown }[]) {
        if (block.type !== 'tool_use' || typeof block.name !== 'string' || block.name === '') {
            continue;
        }
        if (typeof block.id === 'string') {
            if (state.seenIds.has(block.id)) {
                continue;
            }
            state.seenIds.add(block.id);
        }
        state.counts.set(block.name, (state.counts.get(block.name) ?? 0) + 1);
    }
}

/** Tool call counts by tool name. */
export function finishToolCounts(state: ToolCountState): Record<string, number> {
    return Object.fromEntries(state.counts);
}
