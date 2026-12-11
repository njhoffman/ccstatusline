import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';

import { resolveExecutable } from './executable-path';
import {
    getSessionCacheDir,
    readSessionCache,
    writeSessionCache
} from './session-cache';

// What a tmux query printed (trimmed), or null when tmux failed
export type TmuxQuery = (args: string[]) => string | null;

// How long a status line process reuses what an earlier one asked tmux: several
// times the usual refresh interval of 5 seconds, or every other refresh would
// start a tmux client again. An attach from elsewhere or a layout change can
// take this long to show.
export const TMUX_CACHE_TTL_MS = 15_000;

const CACHE_DIR_NAME = 'tmux';

interface CachedAnswer {
    value: string | null;
    at: number;
    // When the file the answer depends on last changed (0: there is none)
    changed?: number;
}

function isCachedAnswer(value: unknown): value is CachedAnswer {
    if (typeof value !== 'object' || value === null) {
        return false;
    }
    const entry = value as Record<string, unknown>;
    return (typeof entry.value === 'string' || entry.value === null) && typeof entry.at === 'number';
}

export const runTmuxQuery: TmuxQuery = (args) => {
    try {
        return execFileSync(resolveExecutable('tmux'), args, {
            encoding: 'utf8',
            timeout: 1000,
            stdio: ['ignore', 'pipe', 'ignore']
        }).trim();
    } catch {
        return null;
    }
};

export interface TmuxCacheOptions {
    env?: NodeJS.ProcessEnv;
    run?: TmuxQuery;
    now?: () => number;
    ttlMs?: number;
    cacheDir?: string;
    // A file whose change makes the kept answers stale
    changedFile?: string;
}

/**
 * A tmux query whose answers are kept on disk for a few seconds, per tmux
 * server (the TMUX socket) and query, so the status line processes of one
 * refresh after another share them. Failures are kept too: outside a running
 * server, asking again each render would cost the same client start.
 */
export function makeCachedTmuxQuery(options: TmuxCacheOptions = {}): TmuxQuery {
    const env = options.env ?? process.env;
    const run = options.run ?? runTmuxQuery;
    const now = options.now ?? (() => Date.now());
    const ttlMs = options.ttlMs ?? TMUX_CACHE_TTL_MS;
    const dir = options.cacheDir ?? getSessionCacheDir(CACHE_DIR_NAME);

    const lastChange = () => {
        try {
            return options.changedFile === undefined ? 0 : fs.statSync(options.changedFile).mtimeMs;
        } catch {
            return 0;
        }
    };

    return (args) => {
        // The key is hashed into a file name by the session cache
        const key = `${env.TMUX ?? ''}\0${args.join('\0')}`;
        const time = now();
        const changed = lastChange();
        const cached = readSessionCache(dir, key);
        if (isCachedAnswer(cached) && time - cached.at >= 0 && time - cached.at < ttlMs && (cached.changed ?? 0) === changed) {
            return cached.value;
        }

        const value = run(args);
        try {
            writeSessionCache(dir, key, { value, at: time, changed } satisfies CachedAnswer, time);
        } catch {
            // An unwritable cache only costs the next render a tmux call
        }
        return value;
    };
}
