import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';

// A lock older than this is assumed to belong to a writer that crashed
// mid-write rather than one that is merely slow; stealing it lets the cache
// recover instead of wedging permanently.
const LOCK_STALE_MS = 2000;

function isEexist(error: unknown): boolean {
    return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'EEXIST';
}

/**
 * Best-effort mutual exclusion for a cache file's read-modify-write (for
 * example writeCachedWidth). Without this, two ccstatusline processes (e.g. two concurrent Claude Code
 * sessions) racing to write the same cache file can each read a snapshot
 * that doesn't include the other's entry yet, and whichever renames last
 * silently clobbers the other's write.
 *
 * Uses O_CREAT|O_EXCL on a `.lock` file as the exclusion primitive (atomic on
 * POSIX filesystems); the file holds its owner's token. Non-blocking: if the
 * lock is held and fresh, the caller skips this write entirely rather than
 * spinning -- the cache is best-effort,
 * so losing one write is fine, but corrupting/clobbering another writer's
 * entry is not. A lock older than LOCK_STALE_MS is assumed abandoned by a
 * crashed writer and is stolen so the cache can't wedge permanently.
 */
export interface CacheLockOptions {
    // How old a lock must be before it counts as abandoned; raise it for work
    // that can take longer than a write
    staleMs?: number;
}

function readToken(filePath: string): string | null {
    try {
        return fs.readFileSync(filePath, 'utf8');
    } catch {
        return null;
    }
}

function createLock(lockPath: string, token: string): void {
    // 'wx' is O_CREAT|O_EXCL: only one process can create the file
    fs.writeFileSync(lockPath, token, { flag: 'wx' });
}

/**
 * Takes over a lock that has been held longer than staleMs. Unlinking it and
 * creating a new one would let two processes that both saw it stale each end
 * up holding a lock (the second unlinks the first one's new lock). Instead
 * the stale lock is renamed to a name of this process's own: of several
 * processes renaming the same file only one succeeds, and the others get
 * ENOENT. The winner then checks it moved the lock it judged stale (another
 * process may have replaced it in between) and puts back one it should not
 * have taken.
 */
function stealStaleLock(lockPath: string, token: string, staleMs: number): boolean {
    const staleToken = readToken(lockPath);
    if (staleToken === null || Date.now() - fs.statSync(lockPath).mtimeMs <= staleMs) {
        return false;
    }
    const movedPath = `${lockPath}.${token}.stale`;
    fs.renameSync(lockPath, movedPath);
    try {
        const moved = readToken(movedPath) === staleToken && Date.now() - fs.statSync(movedPath).mtimeMs > staleMs;
        if (!moved) {
            // A fresh lock of another process: put it back unless a third
            // process has created one since (link never overwrites)
            try {
                fs.linkSync(movedPath, lockPath);
            } catch {
                // That third process holds the lock now
            }
            return false;
        }
    } finally {
        try {
            fs.unlinkSync(movedPath);
        } catch {
            // best-effort
        }
    }
    createLock(lockPath, token);
    return true;
}

function releaseLock(lockPath: string, token: string): void {
    // A lock taken over as stale (fn ran past staleMs) belongs to another
    // process now, and stays
    if (readToken(lockPath) !== token) {
        return;
    }
    try {
        fs.unlinkSync(lockPath);
    } catch {
        // best-effort
    }
}

/** @returns Whether fn ran: false when another process holds a fresh lock. */
export function withCacheLock(cachePath: string, fn: () => void, options: CacheLockOptions = {}): boolean {
    const staleMs = options.staleMs ?? LOCK_STALE_MS;
    const lockPath = `${cachePath}.lock`;
    // Each holder writes its own token into the lock, so it can tell its lock
    // from one another process took over
    const token = `${process.pid}-${randomBytes(8).toString('hex')}`;
    let haveLock = false;
    // Only EEXIST means "another writer genuinely holds the lock" -- anything
    // else (EMFILE under fd pressure, a missing directory, etc.) is unrelated
    // to contention, so the write proceeds unlocked rather than being dropped:
    // this locking is additive protection, and must never make the cache less
    // reliable than it was before locking existed.
    let contended = false;

    try {
        try {
            createLock(lockPath, token);
            haveLock = true;
        } catch (error) {
            if (isEexist(error)) {
                contended = true;
                try {
                    if (stealStaleLock(lockPath, token, staleMs)) {
                        haveLock = true;
                        contended = false;
                    }
                } catch {
                    // Still contended, or another writer already recovered it; skip this write.
                }
            }
        }

        if (haveLock || !contended) {
            fn();
            return true;
        }
        return false;
    } finally {
        if (haveLock) {
            releaseLock(lockPath, token);
        }
    }
}
