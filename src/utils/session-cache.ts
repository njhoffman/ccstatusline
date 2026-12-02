import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

// Small JSON state kept per Claude session, one file each, so status line
// processes of different sessions never write the same file: a shared file
// read, changed and renamed by two sessions at once loses one of the updates.

const PRUNE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

export function getSessionCacheDir(name: string): string {
    return path.join(os.homedir(), '.cache', 'ccstatusline', name);
}

// Session ids are UUIDs; anything else is hashed so it can't leave the folder
function fileNameFor(sessionId: string): string {
    return /^[A-Za-z0-9_-]{1,128}$/.test(sessionId)
        ? `${sessionId}.json`
        : `${createHash('sha256').update(sessionId).digest('hex').slice(0, 32)}.json`;
}

export function getSessionCachePath(dir: string, sessionId: string): string {
    return path.join(dir, fileNameFor(sessionId));
}

export function readSessionCache(dir: string, sessionId: string): unknown {
    try {
        return JSON.parse(fs.readFileSync(getSessionCachePath(dir, sessionId), 'utf8')) as unknown;
    } catch {
        // A missing or torn file is no state
        return null;
    }
}

// Removes the files of sessions untouched for a week
function pruneSessionCaches(dir: string, now: number): void {
    let names: string[];
    try {
        names = fs.readdirSync(dir);
    } catch {
        return;
    }

    for (const name of names) {
        if (!name.endsWith('.json')) {
            continue;
        }
        const filePath = path.join(dir, name);
        try {
            if (now - fs.statSync(filePath).mtimeMs > PRUNE_AFTER_MS) {
                fs.unlinkSync(filePath);
            }
        } catch {
            // Gone already, or another process is pruning
        }
    }
}

/**
 * Writes a session's state atomically. A session's first write also prunes
 * the files of sessions untouched for a week, so the folder stays small
 * without a scan on every render.
 */
export function writeSessionCache(dir: string, sessionId: string, value: unknown, now = Date.now()): void {
    const filePath = getSessionCachePath(dir, sessionId);
    const tempPath = `${filePath}.${process.pid}.tmp`;
    try {
        const isNew = !fs.existsSync(filePath);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(tempPath, JSON.stringify(value), 'utf8');
        fs.renameSync(tempPath, filePath);
        if (isNew) {
            pruneSessionCaches(dir, now);
        }
    } catch {
        // Best effort: rendering never fails over the cache
        try {
            fs.unlinkSync(tempPath);
        } catch { /* nothing to clean up */ }
    }
}
