import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

// Cache families that gain a file per session, login, commit or repository
// and that nothing else removes. Once a day, after a status line has been
// written, the files of each that have not been used for two weeks are
// deleted, as are temp files an interrupted atomic write left behind. A file
// in use is read or written by every render that needs it, so its age stays
// small; reading counts too, as files such as a login's email are written
// once and then only read (on a mount without access times it is fetched
// again after two weeks). The session caches (session-cache.ts) and custom
// command outputs prune themselves.

const DAY_MS = 24 * 60 * 60 * 1000;
const PRUNE_INTERVAL_MS = DAY_MS;
export const UNUSED_AFTER_MS = 14 * DAY_MS;
// Longer than any write takes; a temp file this old lost its writer
export const ORPHANED_TEMP_AFTER_MS = DAY_MS;
// Its mtime is when the last prune started
export const PRUNE_STAMP_FILE = 'prune.stamp';

// Relative to the cache folder; '' is the folder itself
const UNUSED_FAMILIES: { dir: string; pattern: RegExp }[] = [
    // A login's email, its lookup backoff and its in-flight lease (usage-fetch.ts)
    { dir: '', pattern: /^account-email-[0-9a-f]+\.(?:json|lock|inflight)$/ },
    // A session's skill invocations (hook-handler.ts)
    { dir: 'skills', pattern: /^skills-[A-Za-z0-9_-]+\.jsonl$/ },
    // A branch's or commit's pull request, its refresh lock and failure record
    { dir: 'git-review', pattern: /^git-review-[0-9a-f]+\.json(?:\.lock|\.failed)?$/ },
    // A repository's git command outputs (git.ts)
    { dir: 'git-cache', pattern: /^git-[0-9a-f]+\.json$/ }
];

// Written by releases before the usage cache was kept per Claude config
// folder; nothing reads it any more
const LEGACY_FILES = ['usage.json'];

// Node's compile cache manages its own files, and render/ holds the server's socket
const SKIPPED_DIRS = new Set(['compile-cache', 'render']);

export function getCacheRoot(): string {
    return path.join(os.homedir(), '.cache', 'ccstatusline');
}

function removeFile(filePath: string): void {
    try {
        fs.unlinkSync(filePath);
    } catch {
        // Gone already, or another process is pruning
    }
}

function listDir(dir: string): fs.Dirent[] {
    try {
        return fs.readdirSync(dir, { withFileTypes: true });
    } catch {
        return [];
    }
}

function statFile(filePath: string): fs.Stats | null {
    try {
        const stats = fs.statSync(filePath);
        return stats.isFile() ? stats : null;
    } catch {
        return null;
    }
}

function pruneUnused(root: string, now: number): void {
    for (const family of UNUSED_FAMILIES) {
        const dir = path.join(root, family.dir);
        for (const entry of listDir(dir)) {
            if (!entry.isFile() || !family.pattern.test(entry.name)) {
                continue;
            }
            const filePath = path.join(dir, entry.name);
            const stats = statFile(filePath);
            if (stats && now - Math.max(stats.mtimeMs, stats.atimeMs) > UNUSED_AFTER_MS) {
                removeFile(filePath);
            }
        }
    }
}

// Atomic writes name their temp files <target>.<pid>[.<random>].tmp, in the
// target's folder: the cache folder or one of its folders
function pruneOrphanedTempFiles(root: string, now: number): void {
    const dirs = [root, ...listDir(root)
        .filter(entry => entry.isDirectory() && !SKIPPED_DIRS.has(entry.name))
        .map(entry => path.join(root, entry.name))];
    for (const dir of dirs) {
        for (const entry of listDir(dir)) {
            if (!entry.isFile() || !entry.name.endsWith('.tmp')) {
                continue;
            }
            const filePath = path.join(dir, entry.name);
            const stats = statFile(filePath);
            if (stats && now - stats.mtimeMs > ORPHANED_TEMP_AFTER_MS) {
                removeFile(filePath);
            }
        }
    }
}

/** Deletes the unused, orphaned and legacy files of the cache folder. */
export function pruneCaches(root: string, now: number): void {
    for (const name of LEGACY_FILES) {
        removeFile(path.join(root, name));
    }
    pruneUnused(root, now);
    pruneOrphanedTempFiles(root, now);
}

/**
 * Prunes the cache folder when a day has passed since the last prune (by any
 * process), and says whether it did. Called once the status line is out, so
 * it never delays one; it costs a stat when no prune is due.
 */
export function maybePruneCaches(now = Date.now(), root = getCacheRoot()): boolean {
    const stampPath = path.join(root, PRUNE_STAMP_FILE);
    try {
        const age = now - fs.statSync(stampPath).mtimeMs;
        // A stamp dated ahead of now was written under a clock since set back
        if (age >= 0 && age < PRUNE_INTERVAL_MS) {
            return false;
        }
    } catch {
        // Never pruned, or no cache folder yet
    }

    try {
        if (!fs.statSync(root).isDirectory()) {
            return false;
        }
        // Stamped first, so processes drawing meanwhile leave it to this one
        fs.writeFileSync(stampPath, '');
        fs.utimesSync(stampPath, now / 1000, now / 1000);
    } catch {
        return false;
    }

    try {
        pruneCaches(root, now);
    } catch {
        // Best effort: the next day's prune tries again
    }
    return true;
}
