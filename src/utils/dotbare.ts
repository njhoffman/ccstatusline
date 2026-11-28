import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { execGit } from './git';

// dotbare keeps dotfiles in one repository whose work tree is the home directory,
// so a config directory it tracks isn't a git repo that git can find from inside

export interface DotbareLookup {
    homeDir?: string;
    env?: NodeJS.ProcessEnv;
    // Whether the dotbare repository has files at or below a directory
    hasTrackedFiles?: (dir: string, gitDir: string, workTree: string) => boolean;
}

// Where a dotbare directory never applies: the home directory and ~/.config hold
// many projects, and the rest are throwaway
function isExcluded(dir: string, homeDir: string): boolean {
    const relative = path.relative(homeDir, dir);
    if (relative === '' || relative === '.config' || relative.startsWith('..') || path.isAbsolute(relative)) {
        return true;
    }

    const throwaway = ['Downloads', '.cache', path.join('.local', 'share'), 'tmp'];
    return throwaway.some(name => relative === name || relative.startsWith(`${name}${path.sep}`))
        || relative.split(path.sep).includes('scratchpad');
}

// Whether HEAD of the dotbare repository has the directory: ls-tree names it
// once if so, where ls-files would list every file below it
function defaultHasTrackedFiles(dir: string, gitDir: string, workTree: string): boolean {
    const relative = path.relative(workTree, dir);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
        return false;
    }

    try {
        return execGit(
            [`--git-dir=${gitDir}`, `--work-tree=${workTree}`, 'ls-tree', '--full-tree', '--name-only', 'HEAD', '--', relative || '.'],
            dir
        ).trim().length > 0;
    } catch {
        return false;
    }
}

// The config directory a path belongs to: ~/.config/NAME or ~/.NAME
function getConfigDir(relative: string, homeDir: string): string | null {
    const [first, second] = relative.split(path.sep);
    if (first === '.config') {
        return second ? path.join(homeDir, '.config', second) : null;
    }

    return first?.startsWith('.') ? path.join(homeDir, first) : null;
}

function findVersionDir(dir: string, homeDir: string): string | null {
    for (let current = dir; current !== homeDir && current !== path.dirname(current); current = path.dirname(current)) {
        if (fs.existsSync(path.join(current, 'VERSION'))) {
            return current;
        }
    }

    return null;
}

/**
 * The project root of a directory tracked by the dotbare repository, or null when
 * it isn't one: the nearest ancestor with a VERSION, else its config directory
 * (~/NAME for a directory elsewhere under home). Callers check for a real git repo
 * first, because one nested in a dotbare directory wins.
 */
export function findDotbareRoot(cwd: string | undefined, lookup: DotbareLookup = {}): string | null {
    if (!cwd) {
        return null;
    }

    const env = lookup.env ?? process.env;
    const hasTrackedFiles = lookup.hasTrackedFiles ?? defaultHasTrackedFiles;

    let dir: string;
    let homeDir: string;
    try {
        dir = fs.realpathSync(cwd);
        homeDir = fs.realpathSync(lookup.homeDir ?? os.homedir());
    } catch {
        return null;
    }

    if (isExcluded(dir, homeDir)) {
        return null;
    }

    const gitDir = env.DOTBARE_DIR ?? path.join(homeDir, '.cfg');
    const workTree = env.DOTBARE_TREE ?? homeDir;
    if (!fs.existsSync(gitDir)) {
        return null;
    }

    const relative = path.relative(homeDir, dir);
    const configDir = getConfigDir(relative, homeDir);
    const tracked = hasTrackedFiles(dir, gitDir, workTree)
        || (configDir !== null && hasTrackedFiles(configDir, gitDir, workTree));
    if (!tracked) {
        return null;
    }

    const [first = ''] = relative.split(path.sep);
    return findVersionDir(dir, homeDir) ?? configDir ?? path.join(homeDir, first);
}

// Git Root Dir asks on every render outside a git repo, and each answer costs
// up to two git runs, so answers are kept between renders: per directory, while
// the dotbare index is unchanged and for the git cache TTL (with TTL 0, until
// the index changes)

const DOTBARE_CACHE_VERSION = 1;
const DOTBARE_CACHE_MAX_ENTRIES = 200;

interface DotbareCacheEntry {
    root: string | null;
    createdAt: number;
    indexMtimeMs: number | null;
}

interface DotbareCache {
    version: number;
    entries: Record<string, DotbareCacheEntry>;
}

export interface CachedDotbareLookup extends DotbareLookup {
    cachePath?: string;
    ttlMs: number;
    now?: number;
}

export function getDotbareCachePath(): string {
    return path.join(os.homedir(), '.cache', 'ccstatusline', 'dotbare-cache.json');
}

function readDotbareCache(cachePath: string): DotbareCache {
    try {
        const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as { version?: unknown; entries?: unknown } | null;
        if (parsed?.version === DOTBARE_CACHE_VERSION && typeof parsed.entries === 'object' && parsed.entries !== null) {
            return { version: DOTBARE_CACHE_VERSION, entries: parsed.entries as Record<string, DotbareCacheEntry> };
        }
    } catch {
        // A missing or torn file is an empty cache
    }
    return { version: DOTBARE_CACHE_VERSION, entries: {} };
}

function writeDotbareCache(cachePath: string, cache: DotbareCache): void {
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

function getIndexMtimeMs(gitDir: string): number | null {
    try {
        return fs.statSync(path.join(gitDir, 'index')).mtimeMs;
    } catch {
        return null;
    }
}

/** findDotbareRoot, with its answers kept between renders. */
export function findDotbareRootCached(cwd: string | undefined, lookup: CachedDotbareLookup): string | null {
    if (!cwd) {
        return null;
    }

    const env = lookup.env ?? process.env;
    const homeDir = lookup.homeDir ?? os.homedir();
    const gitDir = env.DOTBARE_DIR ?? path.join(homeDir, '.cfg');
    const cachePath = lookup.cachePath ?? getDotbareCachePath();
    const key = createHash('sha256')
        .update(`${path.resolve(cwd)}\0${gitDir}\0${env.DOTBARE_TREE ?? homeDir}`)
        .digest('hex')
        .slice(0, 16);
    const now = lookup.now ?? Date.now();
    const indexMtimeMs = getIndexMtimeMs(gitDir);

    const cache = readDotbareCache(cachePath);
    const cached = cache.entries[key];
    if (cached?.indexMtimeMs === indexMtimeMs && (lookup.ttlMs === 0 || now - cached.createdAt <= lookup.ttlMs)) {
        return cached.root;
    }

    const root = findDotbareRoot(cwd, lookup);
    cache.entries[key] = { root, createdAt: now, indexMtimeMs };
    const keys = Object.keys(cache.entries);
    if (keys.length > DOTBARE_CACHE_MAX_ENTRIES) {
        const oldest = keys.sort((a, b) => (cache.entries[a]?.createdAt ?? 0) - (cache.entries[b]?.createdAt ?? 0));
        for (const stale of oldest.slice(0, keys.length - DOTBARE_CACHE_MAX_ENTRIES)) {
            Reflect.deleteProperty(cache.entries, stale);
        }
    }
    writeDotbareCache(cachePath, cache);
    return root;
}
