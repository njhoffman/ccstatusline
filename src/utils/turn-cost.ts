import {
    getSessionCacheDir,
    readSessionCache,
    writeSessionCache
} from './session-cache';
import type { TurnCount } from './transcript-activity';

// What the latest user turn cost. Claude Code reports only the session's
// running total, so each render records that total under the turn it belongs
// to (named by its prompt's record id). When a new prompt shows up, the last
// total recorded for the turn before it is where the new turn starts from.
//
// Only turns rendered while this ran are known: a turn started before the
// widget was added, or before the last render of a resumed session, has no
// starting total and shows nothing until the next prompt.
//
// Each session keeps its own file, so sessions never overwrite each other's
// totals. Two renders of one session can still finish out of order, so a
// turn's recorded total only ever goes up.

const TURN_COST_CACHE_VERSION = 2;

interface SessionTurnCost {
    version: number;
    promptId: string;
    // The newest session total seen during this turn
    cost: number;
    // The session total when the turn before it ended
    previousEnd: number | null;
}

export interface TurnCostResult {
    // The latest turn's cost so far, or null when its start isn't known
    turnCost: number | null;
    // The session cost over the turns so far
    averageCost: number | null;
}

export interface TurnCostOptions {
    sessionId: string;
    turns: TurnCount;
    sessionCost: number;
    cacheDir?: string;
    now?: number;
}

export function getTurnCostCacheDir(): string {
    return getSessionCacheDir('turn-costs');
}

function readEntry(dir: string, sessionId: string): SessionTurnCost | null {
    const value = readSessionCache(dir, sessionId) as Partial<SessionTurnCost> | null;
    if (value?.version !== TURN_COST_CACHE_VERSION
        || typeof value.promptId !== 'string'
        || typeof value.cost !== 'number'
        || (value.previousEnd !== null && typeof value.previousEnd !== 'number')) {
        return null;
    }
    return value as SessionTurnCost;
}

/** Records this render's session total and works out the latest turn's cost. */
export function updateTurnCost(options: TurnCostOptions): TurnCostResult {
    const { sessionId, turns, sessionCost } = options;
    const averageCost = turns.count > 0 ? sessionCost / turns.count : null;
    if (turns.lastPromptId === null) {
        return { turnCost: null, averageCost };
    }

    const dir = options.cacheDir ?? getTurnCostCacheDir();
    const previous = readEntry(dir, sessionId);

    let entry: SessionTurnCost;
    if (!previous) {
        // The first turn of a session starts from nothing
        entry = { version: TURN_COST_CACHE_VERSION, promptId: turns.lastPromptId, cost: sessionCost, previousEnd: turns.count === 1 ? 0 : null };
    } else if (previous.promptId !== turns.lastPromptId) {
        entry = { version: TURN_COST_CACHE_VERSION, promptId: turns.lastPromptId, cost: sessionCost, previousEnd: previous.cost };
    } else {
        // An older render finishing late must not take the total back
        entry = { ...previous, cost: Math.max(previous.cost, sessionCost) };
    }

    if (previous?.promptId !== entry.promptId || previous.cost !== entry.cost) {
        writeSessionCache(dir, sessionId, entry, options.now);
    }

    if (entry.previousEnd === null) {
        return { turnCost: null, averageCost };
    }

    // A total below the turn's start means Claude Code started counting again
    // (a resumed session), so the turn is everything counted since
    const start = sessionCost < entry.previousEnd ? 0 : entry.previousEnd;
    return { turnCost: sessionCost - start, averageCost };
}
