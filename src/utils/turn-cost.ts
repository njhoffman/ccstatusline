import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import type { TurnCount } from './transcript-activity';

// What the latest user turn cost. Claude Code reports only the session's
// running total, so each render records that total under the turn it belongs
// to (named by its prompt's record id). When a new prompt shows up, the last
// total recorded for the turn before it is where the new turn starts from.
//
// Only turns rendered while this ran are known: a turn started before the
// widget was added, or before the last render of a resumed session, has no
// starting total and shows nothing until the next prompt.

const TURN_COST_CACHE_VERSION = 1;
const TURN_COST_MAX_SESSIONS = 50;

interface SessionTurnCost {
    promptId: string;
    // The newest session total seen during this turn
    cost: number;
    // The session total when the turn before it ended
    previousEnd: number | null;
    updatedAt: number;
}

interface TurnCostCache {
    version: number;
    sessions: Record<string, SessionTurnCost>;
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
    cachePath?: string;
    now?: number;
}

export function getTurnCostCachePath(): string {
    return path.join(os.homedir(), '.cache', 'ccstatusline', 'turn-costs.json');
}

function readCache(cachePath: string): TurnCostCache {
    try {
        const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as { version?: unknown; sessions?: unknown } | null;
        if (parsed?.version === TURN_COST_CACHE_VERSION && typeof parsed.sessions === 'object' && parsed.sessions !== null) {
            return { version: TURN_COST_CACHE_VERSION, sessions: parsed.sessions as Record<string, SessionTurnCost> };
        }
    } catch {
        // A missing or torn file is an empty cache
    }
    return { version: TURN_COST_CACHE_VERSION, sessions: {} };
}

function writeCache(cachePath: string, cache: TurnCostCache): void {
    const tempPath = `${cachePath}.${process.pid}.tmp`;
    try {
        fs.mkdirSync(path.dirname(cachePath), { recursive: true });
        fs.writeFileSync(tempPath, JSON.stringify(cache), 'utf8');
        fs.renameSync(tempPath, cachePath);
    } catch {
        // Best effort: rendering never fails over the cache
        try {
            fs.unlinkSync(tempPath);
        } catch { /* nothing to clean up */ }
    }
}

function pruneSessions(cache: TurnCostCache): void {
    const ids = Object.keys(cache.sessions);
    if (ids.length <= TURN_COST_MAX_SESSIONS) {
        return;
    }

    const oldest = ids.sort((a, b) => (cache.sessions[a]?.updatedAt ?? 0) - (cache.sessions[b]?.updatedAt ?? 0));
    for (const stale of oldest.slice(0, ids.length - TURN_COST_MAX_SESSIONS)) {
        Reflect.deleteProperty(cache.sessions, stale);
    }
}

/** Records this render's session total and works out the latest turn's cost. */
export function updateTurnCost(options: TurnCostOptions): TurnCostResult {
    const { sessionId, turns, sessionCost } = options;
    const averageCost = turns.count > 0 ? sessionCost / turns.count : null;
    if (turns.lastPromptId === null) {
        return { turnCost: null, averageCost };
    }

    const cachePath = options.cachePath ?? getTurnCostCachePath();
    const now = options.now ?? Date.now();
    const cache = readCache(cachePath);
    const previous = cache.sessions[sessionId];

    let entry: SessionTurnCost;
    if (!previous) {
        // The first turn of a session starts from nothing
        entry = { promptId: turns.lastPromptId, cost: sessionCost, previousEnd: turns.count === 1 ? 0 : null, updatedAt: now };
    } else if (previous.promptId !== turns.lastPromptId) {
        entry = { promptId: turns.lastPromptId, cost: sessionCost, previousEnd: previous.cost, updatedAt: now };
    } else {
        entry = { ...previous, cost: sessionCost, updatedAt: now };
    }

    const changed = previous?.promptId !== entry.promptId || previous.cost !== entry.cost;
    if (changed) {
        cache.sessions[sessionId] = entry;
        pruneSessions(cache);
        writeCache(cachePath, cache);
    }

    if (entry.previousEnd === null) {
        return { turnCost: null, averageCost };
    }

    // A total below the turn's start means Claude Code started counting again
    // (a resumed session), so the turn is everything counted since
    const start = sessionCost < entry.previousEnd ? 0 : entry.previousEnd;
    return { turnCost: sessionCost - start, averageCost };
}
