import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

// Subcommands that, as the status line runs them, answer from the repository's
// HEAD, refs, config and commits alone: neither the index nor the work tree
// changes what they print
const REFS_ONLY_SUBCOMMANDS = new Set(['describe', 'remote', 'rev-list', 'rev-parse', 'symbolic-ref', 'tag']);

// Variables that can point git at another repository than the one found from
// the session's directory
const REPOSITORY_VARIABLES = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_CEILING_DIRECTORIES'];

// A repository with more ref directories than this isn't worth walking each draw
const MAX_REF_DIRECTORIES = 500;

export function isRefsOnlyGitCommand(args: string[]): boolean {
    return REFS_ONLY_SUBCOMMANDS.has(args[0] ?? '');
}

function readFile(filePath: string): string | null {
    try {
        return fs.readFileSync(filePath, 'utf-8');
    } catch {
        return null;
    }
}

function stamp(filePath: string): string {
    try {
        const stats = fs.statSync(filePath);
        return `${stats.mtimeMs}:${stats.size}:${stats.ino}`;
    } catch {
        return '-';
    }
}

// Adds the stamp of each directory under dir. Git updates a loose ref by
// renaming a lock file over it, which changes the directory's own mtime, so
// the ref files needn't be read. False when that can't be relied on.
function stampRefDirectories(dir: string, parts: string[]): boolean {
    const pending = [dir];
    for (let current = pending.pop(); current !== undefined; current = pending.pop()) {
        // Stamped before it is listed, so a change in between shows next time
        parts.push(current, stamp(current));
        if (parts.length > MAX_REF_DIRECTORIES * 2) {
            return false;
        }

        let entries: fs.Dirent[];
        try {
            entries = fs.readdirSync(current, { withFileTypes: true });
        } catch {
            return false;
        }
        for (const entry of entries) {
            if (entry.isSymbolicLink()) {
                return false;
            }
            if (entry.isDirectory()) {
                pending.push(path.join(current, entry.name));
            }
        }
    }
    return true;
}

/**
 * A digest that changes when the repository's HEAD, refs or own config do, for
 * loose, packed and reftable refs and linked worktrees. Costs a few stats
 * rather than a git process. Null when the changes can't be told this way.
 */
export function getGitRefsFingerprint(gitDir: string, env: NodeJS.ProcessEnv = process.env): string | null {
    if (REPOSITORY_VARIABLES.some(name => env[name] !== undefined)) {
        return null;
    }

    const head = readFile(path.join(gitDir, 'HEAD'));
    if (head === null) {
        return null;
    }

    // A linked worktree has its own HEAD and shares the rest
    const commonDirFile = readFile(path.join(gitDir, 'commondir'))?.trim();
    const commonDir = commonDirFile ? path.resolve(gitDir, commonDirFile) : gitDir;

    const parts = [head];
    if (!stampRefDirectories(path.join(commonDir, 'refs'), parts)) {
        return null;
    }
    if (commonDir !== gitDir && fs.existsSync(path.join(gitDir, 'refs')) && !stampRefDirectories(path.join(gitDir, 'refs'), parts)) {
        return null;
    }
    for (const file of ['packed-refs', 'config', 'shallow', 'reftable/tables.list']) {
        parts.push(stamp(path.join(commonDir, file)));
    }
    for (const file of ['config.worktree', 'reftable/tables.list']) {
        parts.push(stamp(path.join(gitDir, file)));
    }

    return createHash('sha256').update(parts.join('\0')).digest('hex').slice(0, 32);
}
