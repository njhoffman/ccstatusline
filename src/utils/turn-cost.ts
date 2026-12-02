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
    // How many prompts came before the session total last started from zero:
    // 0 for a session seen from its first prompt, the prompts before a drop in
    // the total (a resumed session starts counting again), null when unknown
    costStartTurn?: number | null;
}

export interface TurnCostResult {
    // The latest turn's cost so far, or null when its start isn't known
    turnCost: number | null;
    // The session cost over the turns it covers: since the total last started
    // from zero when that was seen, else all of them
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

function averageOver(cost: number, turns: number): number | null {
    return turns > 0 ? cost / turns : null;
}

function readEntry(dir: string, sessionId: string): SessionTurnCost | null {
    const value = readSessionCache(dir, sessionId) as Partial<SessionTurnCost> | null;
    if (value?.version !== TURN_COST_CACHE_VERSION
        || typeof value.promptId !== 'string'
        || typeof value.cost !== 'number'
        || (value.previousEnd !== null && typeof value.previousEnd !== 'number')
        || (value.costStartTurn !== undefined && value.costStartTurn !== null && typeof value.costStartTurn !== 'number')) {
        return null;
    }
    return value as SessionTurnCost;
}

/** Records this render's session total and works out the latest turn's cost. */
export function updateTurnCost(options: TurnCostOptions): TurnCostResult {
    const { sessionId, turns, sessionCost } = options;
    if (turns.lastPromptId === null) {
        return { turnCost: null, averageCost: averageOver(sessionCost, turns.count) };
    }

    const dir = options.cacheDir ?? getTurnCostCacheDir();
    const previous = readEntry(dir, sessionId);

    let entry: SessionTurnCost;
    if (!previous) {
        // The first turn of a session starts from nothing
        const fromStart = turns.count === 1;
        entry = {
            version: TURN_COST_CACHE_VERSION,
            promptId: turns.lastPromptId,
            cost: sessionCost,
            previousEnd: fromStart ? 0 : null,
            costStartTurn: fromStart ? 0 : null
        };
    } else if (previous.promptId !== turns.lastPromptId) {
        // A total below the last one recorded started from zero with this turn
        const restarted = sessionCost < previous.cost;
        entry = {
            version: TURN_COST_CACHE_VERSION,
            promptId: turns.lastPromptId,
            cost: sessionCost,
            previousEnd: previous.cost,
            costStartTurn: restarted ? Math.max(0, turns.count - 1) : (previous.costStartTurn ?? null)
        };
    } else {
        // An older render finishing late must not take the total back
        entry = { ...previous, cost: Math.max(previous.cost, sessionCost) };
    }

    if (previous?.promptId !== entry.promptId || previous.cost !== entry.cost) {
        writeSessionCache(dir, sessionId, entry, options.now);
    }

    const averageCost = averageOver(sessionCost, turns.count - (entry.costStartTurn ?? 0));
    if (entry.previousEnd === null) {
        return { turnCost: null, averageCost };
    }

    // A total below the turn's start means Claude Code started counting again
    // (a resumed session), so the turn is everything counted since
    const start = sessionCost < entry.previousEnd ? 0 : entry.previousEnd;
    return { turnCost: sessionCost - start, averageCost };
}
