import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import type { RenderContext } from '../types/RenderContext';

import {
    findDotbareRootCached,
    type DotbareLookup
} from './dotbare';
import {
    execGit,
    getGitCacheTtlMs,
    isInsideGitWorkTree,
    resolveGitCwd
} from './git';

// Git Branch and Git Ahead/Behind in a directory dotbare tracks: git can't find
// that repository from inside the directory, so these runs name its git dir and
// work tree. Answers are kept between renders while the repository's HEAD,
// index, fetches and remote refs are unchanged, and for the git cache TTL
// (with TTL 0, until one of them changes).

const CACHE_VERSION = 1;
const CACHE_MAX_ENTRIES = 50;

export interface DotbareRepo {
    gitDir: string;
    workTree: string;
}

interface CacheEntry {
    output: string | null;
    createdAt: number;
    stamp: string;
}

interface Cache {
    version: number;
    entries: Record<string, CacheEntry>;
}

export interface DotbareGitOptions extends DotbareLookup {
    cachePath?: string;
    ttlMs: number;
    now?: number;
    run?: (args: string[], cwd: string) => string;
}

export function getDotbareRepo(lookup: DotbareLookup = {}): DotbareRepo {
    const env = lookup.env ?? process.env;
    const homeDir = lookup.homeDir ?? os.homedir();
    return {
        gitDir: env.DOTBARE_DIR ?? path.join(homeDir, '.cfg'),
        workTree: env.DOTBARE_TREE ?? homeDir
    };
}

export function getDotbareGitCachePath(): string {
    return path.join(os.homedir(), '.cache', 'ccstatusline', 'dotbare-git-cache.json');
}

function mtimeOf(file: string): string {
    try {
        return String(fs.statSync(file).mtimeMs);
    } catch {
        return '-';
    }
}

// What a cached answer depends on: HEAD and the index (commits, checkouts),
// FETCH_HEAD and packed-refs (fetches), and each remote-tracking ref (pushes)
function getStamp(gitDir: string): string {
    const files = ['HEAD', 'index', 'FETCH_HEAD', 'packed-refs', path.join('logs', 'HEAD')]
        .map(name => path.join(gitDir, name));
    const remotes = path.join(gitDir, 'refs', 'remotes');
    try {
        for (const remote of fs.readdirSync(remotes)) {
            const dir = path.join(remotes, remote);
            for (const ref of fs.readdirSync(dir)) {
                files.push(path.join(dir, ref));
            }
        }
    } catch {
        // No remote-tracking refs, or nested ones: the other files still count
    }
    return files.map(mtimeOf).join(',');
}

function readCache(cachePath: string): Cache {
    try {
        const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as { version?: unknown; entries?: unknown } | null;
        if (parsed?.version === CACHE_VERSION && typeof parsed.entries === 'object' && parsed.entries !== null) {
            return { version: CACHE_VERSION, entries: parsed.entries as Record<string, CacheEntry> };
        }
    } catch {
        // A missing or torn file is an empty cache
    }
    return { version: CACHE_VERSION, entries: {} };
}

function writeCache(cachePath: string, cache: Cache): void {
    const tempPath = `${cachePath}.${process.pid}.tmp`;
    try {
        fs.mkdirSync(path.dirname(cachePath), { recursive: true });
        fs.writeFileSync(tempPath, JSON.stringify(cache), 'utf8');
        fs.renameSync(tempPath, cachePath);
    } catch {
        try {
            fs.unlinkSync(tempPath);
        } catch { /* nothing to clean up */ }
    }
}

/** What git printed for args in the dotbare repository, trimmed; null when it failed or printed nothing. */
export function runDotbareGit(args: string[], options: DotbareGitOptions): string | null {
    const repo = getDotbareRepo(options);
    const cachePath = options.cachePath ?? getDotbareGitCachePath();
    const key = createHash('sha256')
        .update(`${repo.gitDir}\0${repo.workTree}\0${args.join('\0')}`)
        .digest('hex')
        .slice(0, 16);
    const now = options.now ?? Date.now();
    const stamp = getStamp(repo.gitDir);

    const cache = readCache(cachePath);
    const cached = cache.entries[key];
    if (cached?.stamp === stamp && (options.ttlMs === 0 || now - cached.createdAt <= options.ttlMs)) {
        return cached.output;
    }

    const run = options.run ?? ((gitArgs: string[], cwd: string) => execGit(gitArgs, cwd));
    let output: string | null;
    try {
        output = run([`--git-dir=${repo.gitDir}`, `--work-tree=${repo.workTree}`, ...args], repo.workTree).trim() || null;
    } catch {
        output = null;
    }

    cache.entries[key] = { output, createdAt: now, stamp };
    const keys = Object.keys(cache.entries);
    if (keys.length > CACHE_MAX_ENTRIES) {
        const oldest = keys.sort((a, b) => (cache.entries[a]?.createdAt ?? 0) - (cache.entries[b]?.createdAt ?? 0));
        for (const stale of oldest.slice(0, keys.length - CACHE_MAX_ENTRIES)) {
            Reflect.deleteProperty(cache.entries, stale);
        }
    }
    writeCache(cachePath, cache);
    return output;
}

/**
 * Whether the session sits in a directory dotbare tracks, outside any git
 * repository: a repository nested inside one wins, as for Git Root Dir.
 */
export function isInDotbareDir(context: RenderContext): boolean {
    if (isInsideGitWorkTree(context)) {
        return false;
    }
    return findDotbareRootCached(resolveGitCwd(context), { ttlMs: getGitCacheTtlMs(context) }) !== null;
}

/** The dotbare repository's branch, or its short commit when HEAD is detached. */
export function getDotbareBranch(context: RenderContext, options?: Partial<DotbareGitOptions>): string | null {
    const opts: DotbareGitOptions = { ttlMs: getGitCacheTtlMs(context), ...options };
    const ref = runDotbareGit(['symbolic-ref', 'HEAD'], opts);
    if (ref) {
        return ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : ref;
    }
    const sha = runDotbareGit(['rev-parse', '--short', 'HEAD'], opts);
    return sha ? `(${sha})` : null;
}

/** Commits the dotbare repository's branch is ahead of and behind its upstream. */
export function getDotbareAheadBehind(context: RenderContext, options?: Partial<DotbareGitOptions>): { ahead: number; behind: number } | null {
    const opts: DotbareGitOptions = { ttlMs: getGitCacheTtlMs(context), ...options };
    const output = runDotbareGit(['rev-list', '--left-right', '--count', 'HEAD...@{upstream}'], opts);
    const [ahead, behind] = (output ?? '').split(/\s+/).map(part => Number.parseInt(part, 10));
    if (ahead === undefined || behind === undefined || Number.isNaN(ahead) || Number.isNaN(behind)) {
        return null;
    }
    return { ahead, behind };
}
