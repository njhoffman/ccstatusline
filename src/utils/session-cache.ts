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

// Session ids are UUIDs; anything else (a transcript path) is hashed so it
// can't leave the folder
function fileNameFor(sessionId: string, extension: string): string {
    return /^[A-Za-z0-9_-]{1,128}$/.test(sessionId)
        ? `${sessionId}${extension}`
        : `${createHash('sha256').update(sessionId).digest('hex').slice(0, 32)}${extension}`;
}

export function getSessionCachePath(dir: string, sessionId: string, extension = '.json'): string {
    return path.join(dir, fileNameFor(sessionId, extension));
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
        if (!name.endsWith('.json') && !name.endsWith('.bin')) {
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
    writeSessionCacheFile(dir, sessionId, '.json', JSON.stringify(value), now);
}

/** Binary state, in a .bin file beside the JSON ones. */
export function readSessionCacheBytes(dir: string, sessionId: string): Buffer | null {
    try {
        return fs.readFileSync(getSessionCachePath(dir, sessionId, '.bin'));
    } catch {
        return null;
    }
}

export function writeSessionCacheBytes(dir: string, sessionId: string, bytes: Buffer, now = Date.now()): void {
    writeSessionCacheFile(dir, sessionId, '.bin', bytes, now);
}

function writeSessionCacheFile(dir: string, sessionId: string, extension: string, content: string | Buffer, now: number): void {
    const filePath = getSessionCachePath(dir, sessionId, extension);
    const tempPath = `${filePath}.${process.pid}.tmp`;
    try {
        const isNew = !fs.existsSync(filePath);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(tempPath, content);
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
