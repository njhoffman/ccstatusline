import path from 'node:path';
import {
    describe,
    expect,
    it,
    vi
} from 'vitest';

import * as executablePath from '../executable-path';
import { GIT_HARDENING_ARGS } from '../git-hardening';
import {
    computeCiRollup,
    fetchGitReviewData,
    getCachedGitCiChecks,
    getCachedGitReviewData,
    isLocalRemoteUrl,
    refreshGitReviewCacheFromCli,
    type GitReviewCacheDeps
} from '../git-review-cache';

import { mockExecutableResolution } from './executable-path-test-helpers';
import { gitCommandOf } from './git-test-helpers';

interface FakeCacheFile {
    content: string;
    mtimeMs: number;
}

interface PrCacheHarness {
    cacheFiles: Map<string, FakeCacheFile>;
    deps: GitReviewCacheDeps;
    // Paths written, and renames, in order
    writes: string[];
    renames: { from: string; to: string }[];
    execCalls: { args: string[]; cmd: string; cwd?: string; env?: NodeJS.ProcessEnv }[];
    ghDurations: number[];
    ghResponses: (Error | string)[];
    commitResponses: (Error | string)[];
    setPushedCommit: (commit: string) => void;
    glabResponses: (Error | string)[];
    spawnCalls: { args: string[]; command: string }[];
    advanceNow: (milliseconds: number) => void;
    setCurrentRef: (ref: string) => void;
    addTag: (name: string) => void;
    setOriginRemoteUrl: (url: string) => void;
    setGlabAvailable: (available: boolean) => void;
    setCliAuthedForHost: (cli: 'gh' | 'glab', host: string, authed: boolean) => void;
    setSshHostAlias: (host: string, hostname: string) => void;
}

function createHarness(): PrCacheHarness {
    const cacheFiles = new Map<string, FakeCacheFile>();
    const execCalls: { args: string[]; cmd: string; cwd?: string; env?: NodeJS.ProcessEnv }[] = [];
    const ghDurations: number[] = [];
    const ghResponses: (Error | string)[] = [];
    const glabResponses: (Error | string)[] = [];
    const commitResponses: (Error | string)[] = [];
    let pushedCommit: string | null = null;
    const spawnCalls: { args: string[]; command: string }[] = [];
    const writes: string[] = [];
    const renames: { from: string; to: string }[] = [];
    let now = 1_700_000_000_000;
    let currentRef = 'feature/cache-a';
    const tags = new Set<string>();
    let originRemoteUrl: string | null = null;
    let glabAvailable = false;
    const authedHosts: Record<'gh' | 'glab', Set<string>> = {
        gh: new Set(),
        glab: new Set()
    };
    const sshHostAliases = new Map<string, string>();

    const deps: GitReviewCacheDeps = {
        closeSync: () => undefined,
        execFileSync: ((cmd, args, options) => {
            const commandArgs = Array.isArray(args)
                ? args.map(arg => String(arg))
                : [];
            execCalls.push({
                args: commandArgs,
                cmd,
                cwd: typeof options === 'object' && 'cwd' in options
                    ? String(options.cwd)
                    : undefined,
                env: typeof options === 'object' && 'env' in options
                    ? options.env
                    : undefined
            });
            const gitArgs = cmd === 'git' ? gitCommandOf(commandArgs).split(' ') : [];

            if (cmd === 'git' && gitArgs[0] === 'remote') {
                if (originRemoteUrl === null) {
                    throw new Error('no origin configured');
                }
                return `${originRemoteUrl}\n`;
            }
            if (cmd === 'git' && gitArgs[0] === 'symbolic-ref') {
                // As git does: the full ref, or with --short the branch name,
                // which becomes `heads/<name>` when a tag has the same name
                if (!gitArgs.includes('--short'))
                    return `refs/heads/${currentRef}\n`;
                return `${tags.has(currentRef) ? 'heads/' : ''}${currentRef}\n`;
            }
            if (cmd === 'git' && gitArgs[0] === 'rev-parse')
                return 'abc123\n';
            if (cmd === 'ssh' && commandArgs[0] === '-G') {
                const host = commandArgs.at(-1);
                if (!host)
                    throw new Error('missing ssh host');
                return `hostname ${sshHostAliases.get(host) ?? host}\n`;
            }
            if (cmd === 'gh' && commandArgs[0] === '--version')
                return 'gh version 2.0.0\n';
            if (cmd === 'gh' && commandArgs[0] === 'auth' && commandArgs[1] === 'status') {
                const hostIdx = commandArgs.indexOf('--hostname');
                const host = hostIdx >= 0 ? commandArgs[hostIdx + 1] : undefined;
                if (!host || !authedHosts.gh.has(host))
                    throw new Error(`gh not authed for ${host ?? '<unspecified>'}`);
                return '';
            }
            if (cmd === 'git' && gitArgs[0] === 'merge-base') {
                if (pushedCommit === null)
                    throw new Error('no upstream configured');
                return `${pushedCommit}\n`;
            }
            if (cmd === 'gh' && commandArgs[0] === 'api') {
                const response = commitResponses.shift();
                if (response instanceof Error)
                    throw response;
                return response ?? '{}';
            }
            if (cmd === 'gh' && commandArgs[0] === 'pr') {
                now += ghDurations.shift() ?? 0;
                const response = ghResponses.shift();
                if (response instanceof Error)
                    throw response;
                return response ?? '';
            }
            if (cmd === 'glab' && commandArgs[0] === '--version') {
                if (!glabAvailable)
                    throw new Error('glab not installed');
                return 'glab 1.44.0\n';
            }
            if (cmd === 'glab' && commandArgs[0] === 'auth' && commandArgs[1] === 'status') {
                if (!glabAvailable)
                    throw new Error('glab not installed');
                const hostIdx = commandArgs.indexOf('--hostname');
                const host = hostIdx >= 0 ? commandArgs[hostIdx + 1] : undefined;
                if (!host || !authedHosts.glab.has(host))
                    throw new Error(`glab not authed for ${host ?? '<unspecified>'}`);
                return '';
            }
            if (cmd === 'glab' && commandArgs[0] === 'mr') {
                const response = glabResponses.shift();
                if (response instanceof Error)
                    throw response;
                return response ?? '';
            }

            throw new Error(`Unexpected command: ${cmd} ${commandArgs.join(' ')}`);
        }) as GitReviewCacheDeps['execFileSync'],
        existsSync: filePath => cacheFiles.has(String(filePath)),
        getExecPath: () => '/usr/bin/node',
        getHomedir: () => '/tmp/home',
        mkdirSync: () => undefined,
        openSync: (filePath) => {
            const normalizedPath = String(filePath);
            if (cacheFiles.has(normalizedPath)) {
                throw new Error('EEXIST');
            }
            cacheFiles.set(normalizedPath, { content: '', mtimeMs: now });
            return 42;
        },
        now: () => now,
        readFileSync: (filePath => cacheFiles.get(String(filePath))?.content ?? '') as GitReviewCacheDeps['readFileSync'],
        renameSync: (from, to) => {
            const file = cacheFiles.get(String(from));
            if (!file) {
                throw new Error('ENOENT');
            }
            cacheFiles.delete(String(from));
            cacheFiles.set(String(to), file);
            renames.push({ from: String(from), to: String(to) });
        },
        getScriptPath: () => '/app/ccstatusline.js',
        spawn: ((command, args) => {
            spawnCalls.push({
                args: Array.isArray(args) ? args.map(arg => String(arg)) : [],
                command
            });
            return { unref: () => undefined };
        }) as GitReviewCacheDeps['spawn'],
        statSync: (filePath => ({ mtimeMs: cacheFiles.get(String(filePath))?.mtimeMs ?? now })) as GitReviewCacheDeps['statSync'],
        unlinkSync: (filePath) => {
            if (!cacheFiles.delete(String(filePath))) {
                throw new Error('ENOENT');
            }
        },
        writeFileSync: (filePath, content) => {
            writes.push(String(filePath));
            const normalizedContent = typeof content === 'string'
                ? content
                : Buffer.isBuffer(content)
                    ? content.toString('utf8')
                    : '';
            cacheFiles.set(String(filePath), {
                content: normalizedContent,
                mtimeMs: now
            });
        }
    };

    return {
        cacheFiles,
        deps,
        writes,
        renames,
        execCalls,
        ghDurations,
        ghResponses,
        glabResponses,
        commitResponses,
        spawnCalls,
        setPushedCommit: (commit: string) => {
            pushedCommit = commit;
        },
        advanceNow: (milliseconds) => {
            now += milliseconds;
        },
        setCurrentRef: (ref: string) => {
            currentRef = ref;
        },
        addTag: (name: string) => {
            tags.add(name);
        },
        setOriginRemoteUrl: (url: string) => {
            originRemoteUrl = url;
        },
        setGlabAvailable: (available: boolean) => {
            glabAvailable = available;
        },
        setCliAuthedForHost: (cli: 'gh' | 'glab', host: string, authed: boolean) => {
            if (authed) {
                authedHosts[cli].add(host);
            } else {
                authedHosts[cli].delete(host);
            }
        },
        setSshHostAlias: (host: string, hostname: string) => {
            sshHostAliases.set(host, hostname);
        }
    };
}

function prepareCachePath(harness: PrCacheHarness): string {
    getCachedGitReviewData('/tmp/repo', {}, harness.deps);
    const lockPath = [...harness.cacheFiles.keys()].find(filePath => filePath.endsWith('.lock'));
    if (!lockPath) {
        throw new Error('Expected a refresh lock');
    }
    harness.cacheFiles.delete(lockPath);
    harness.spawnCalls.length = 0;
    return lockPath.slice(0, -'.lock'.length);
}

// The git config that the environment gives git run by another program
function gitConfigFromEnv(env: NodeJS.ProcessEnv | undefined): [string, string][] {
    const count = Number.parseInt(env?.GIT_CONFIG_COUNT ?? '0', 10);
    return Array.from({ length: count }, (_, index): [string, string] => [
        env?.[`GIT_CONFIG_KEY_${index}`] ?? '',
        env?.[`GIT_CONFIG_VALUE_${index}`] ?? ''
    ]);
}

// The fields a gh call asks for: the value after --json
function jsonFields(args: string[] | undefined): string | undefined {
    const index = args?.indexOf('--json') ?? -1;
    return index >= 0 ? args?.[index + 1] : undefined;
}

// A gh call's arguments without its --json fields: what it looks up
function withoutJsonFields(args: string[] | undefined): string[] {
    const index = args?.indexOf('--json') ?? -1;
    return index >= 0 ? [...(args ?? []).slice(0, index), ...(args ?? []).slice(index + 2)] : [...(args ?? [])];
}

mockExecutableResolution();

describe('git-review-cache', () => {
    it('looks up git, gh and ssh on PATH before running them', () => {
        const resolve = vi.spyOn(executablePath, 'resolveExecutable').mockImplementation(name => name);
        try {
            const harness = createHarness();
            harness.setOriginRemoteUrl('git@mygit:example-owner/example-repo.git');
            harness.setSshHostAlias('mygit', 'github.com');
            harness.setCliAuthedForHost('gh', 'github.com', true);
            harness.ghResponses.push(new Error('no pull request found'));
            harness.ghResponses.push(new Error('no pull request found'));

            fetchGitReviewData('/tmp/repo', harness.deps);

            const looked = new Set(resolve.mock.calls.map(call => call[0]));
            expect([...looked].sort()).toEqual(['gh', 'git', 'ssh']);
        } finally {
            resolve.mockRestore();
        }
    });

    it('looks up glab on PATH before running it', () => {
        const resolve = vi.spyOn(executablePath, 'resolveExecutable').mockImplementation(name => name);
        try {
            const harness = createHarness();
            harness.setOriginRemoteUrl('git@gitlab.com:owner/repo.git');
            harness.setGlabAvailable(true);
            harness.glabResponses.push(new Error('no merge request found'));
            harness.glabResponses.push(new Error('no merge request found'));

            fetchGitReviewData('/tmp/repo', harness.deps);

            expect(resolve.mock.calls.map(call => call[0])).toContain('glab');
        } finally {
            resolve.mockRestore();
        }
    });

    it('treats gh as unavailable when it isn\'t on PATH', () => {
        const resolve = vi.spyOn(executablePath, 'resolveExecutable').mockImplementation((name) => {
            if (name === 'gh') {
                throw new Error('gh was not found on PATH');
            }
            return name;
        });
        try {
            const harness = createHarness();
            harness.setOriginRemoteUrl('https://github.com/example-owner/example-repo.git');

            expect(fetchGitReviewData('/tmp/repo', harness.deps)).toBeNull();
            expect(harness.execCalls.filter(call => call.cmd === 'gh')).toHaveLength(0);
        } finally {
            resolve.mockRestore();
        }
    });

    it('runs git with the hardening config, and gives it to the git that gh runs', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('https://github.com/example-owner/example-repo.git');
        harness.ghResponses.push(new Error('no pull request found'));
        harness.ghResponses.push(new Error('no pull request found'));

        fetchGitReviewData('/tmp/repo', harness.deps);

        const gitCalls = harness.execCalls.filter(call => call.cmd === 'git');
        expect(gitCalls.length).toBeGreaterThan(0);
        expect(gitCalls.every(call => call.args.slice(0, GIT_HARDENING_ARGS.length).join(' ') === GIT_HARDENING_ARGS.join(' '))).toBe(true);

        const ghPrCalls = harness.execCalls.filter(call => call.cmd === 'gh' && call.args[0] === 'pr');
        expect(ghPrCalls).toHaveLength(2);
        for (const call of ghPrCalls) {
            expect(gitConfigFromEnv(call.env)).toEqual(expect.arrayContaining([
                ['core.fsmonitor', ''],
                ['safe.bareRepository', 'explicit']
            ]));
        }
    });

    it('gives the hardening config to the git that glab runs', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('git@gitlab.com:owner/repo.git');
        harness.setGlabAvailable(true);
        harness.glabResponses.push(new Error('no merge request found'));
        harness.glabResponses.push(new Error('no merge request found'));

        fetchGitReviewData('/tmp/repo', harness.deps);

        const glabMrCalls = harness.execCalls.filter(call => call.cmd === 'glab' && call.args[0] === 'mr');
        expect(glabMrCalls.length).toBeGreaterThan(0);
        for (const call of glabMrCalls) {
            expect(gitConfigFromEnv(call.env)).toEqual(expect.arrayContaining([
                ['core.fsmonitor', ''],
                ['safe.bareRepository', 'explicit']
            ]));
        }
    });

    it('negative-caches failed gh PR lookups', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('https://github.com/example-owner/example-repo.git');
        harness.ghResponses.push(new Error('no pull request found'));
        harness.ghResponses.push(new Error('no pull request found'));

        expect(fetchGitReviewData('/tmp/repo', harness.deps)).toBeNull();

        const ghCallsAfterFirstRender = harness.execCalls.filter(call => call.cmd === 'gh');
        expect(ghCallsAfterFirstRender).toHaveLength(3);
        const ghPrCalls = ghCallsAfterFirstRender.filter(call => call.args[0] === 'pr');
        expect(ghPrCalls).toHaveLength(2);
        expect(ghPrCalls[0]?.args).not.toContain('--repo');
        expect(ghPrCalls[1]?.args).toContain('--repo');
        expect(ghPrCalls.every(call => jsonFields(call.args) === 'url,number,title,state,reviewDecision')).toBe(true);

        const cachedMissEntry = [...harness.cacheFiles.values()].at(0);
        expect(JSON.parse(cachedMissEntry?.content ?? '')).toEqual({
            checksQueried: true,
            data: null,
            version: 1
        });

        expect(fetchGitReviewData('/tmp/repo', harness.deps)).toBeNull();

        const ghCallsAfterSecondRender = harness.execCalls.filter(call => call.cmd === 'gh');
        expect(ghCallsAfterSecondRender).toHaveLength(3);
    });

    it('does not retry metadata-only for ordinary CI lookup failures', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('https://github.com/example-owner/example-repo.git');
        harness.ghResponses.push(new Error('no pull request found'));
        harness.ghResponses.push(new Error('no pull request found'));

        expect(fetchGitReviewData('/tmp/repo', harness.deps, { includeChecks: true })).toBeNull();

        const ghPrCalls = harness.execCalls.filter(
            call => call.cmd === 'gh' && call.args[0] === 'pr'
        );
        expect(ghPrCalls).toHaveLength(2);
        expect(ghPrCalls[0]?.args).not.toContain('--repo');
        expect(ghPrCalls[1]?.args).toContain('--repo');
        expect(ghPrCalls.every(call => jsonFields(call.args)?.includes('statusCheckRollup'))).toBe(true);
    });

    it('shares one deadline across unpinned and pinned CI lookups', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('https://github.com/example-owner/example-repo.git');
        harness.ghDurations.push(5_000);
        harness.ghResponses.push(new Error('timed out'));
        harness.ghResponses.push(JSON.stringify({
            number: 42,
            reviewDecision: '',
            state: 'OPEN',
            title: 'Too late',
            url: 'https://github.com/example-owner/example-repo/pull/42'
        }));

        expect(fetchGitReviewData('/tmp/repo', harness.deps, { includeChecks: true })).toBeNull();

        const ghPrCalls = harness.execCalls.filter(
            call => call.cmd === 'gh' && call.args[0] === 'pr'
        );
        expect(ghPrCalls).toHaveLength(1);
    });

    it('returns immediately on a cache miss and schedules one metadata refresh', () => {
        const harness = createHarness();

        expect(getCachedGitReviewData('/tmp/repo', {}, harness.deps)).toBeNull();
        expect(getCachedGitReviewData('/tmp/repo', {}, harness.deps)).toBeNull();

        expect(harness.execCalls.filter(call => call.cmd === 'gh')).toHaveLength(0);
        expect(harness.spawnCalls).toHaveLength(1);
        expect(harness.spawnCalls[0]?.command).toBe('/usr/bin/node');
        expect(harness.spawnCalls[0]?.args.slice(0, 4)).toEqual([
            '/app/ccstatusline.js',
            '--internal-refresh-git-review-cache',
            '/tmp/repo',
            'metadata'
        ]);
    });

    it('refreshes through the detached CLI mode and releases its lock', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('https://github.com/example-owner/example-repo.git');
        harness.ghResponses.push(JSON.stringify({
            number: 42,
            reviewDecision: '',
            state: 'OPEN',
            title: 'Background result',
            url: 'https://github.com/example-owner/example-repo/pull/42'
        }));

        expect(getCachedGitReviewData('/tmp/repo', {}, harness.deps)).toBeNull();
        const lockPath = [...harness.cacheFiles.keys()].find(filePath => filePath.endsWith('.lock'));
        expect(lockPath).toBeDefined();
        refreshGitReviewCacheFromCli('/tmp/repo', {}, lockPath ?? '', harness.deps);

        expect([...harness.cacheFiles.keys()].some(filePath => filePath.endsWith('.lock'))).toBe(false);
        expect(getCachedGitReviewData('/tmp/repo', {}, harness.deps)?.title).toBe('Background result');
        expect(harness.spawnCalls).toHaveLength(1);
    });

    it('writes the cache to a temp file renamed over it, so another session never reads it half written', () => {
        const harness = createHarness();
        const cachePath = prepareCachePath(harness);
        harness.ghResponses.push(new Error('no pull request found'));
        harness.ghResponses.push(new Error('no pull request found'));

        expect(fetchGitReviewData('/tmp/repo', harness.deps)).toBeNull();

        expect(harness.writes).not.toContain(cachePath);
        expect(harness.renames).toHaveLength(1);
        expect(harness.renames[0]?.to).toBe(cachePath);
        expect(harness.writes).toContain(harness.renames[0]?.from);
        expect(path.dirname(harness.renames[0]?.from ?? '')).toBe(path.dirname(cachePath));
        expect([...harness.cacheFiles.keys()]).toEqual([cachePath]);
    });

    it('returns stale data while scheduling a refresh', () => {
        const harness = createHarness();
        harness.ghResponses.push(JSON.stringify({
            number: 42,
            reviewDecision: '',
            state: 'OPEN',
            title: 'Stale but useful',
            url: 'https://github.com/example-owner/example-repo/pull/42'
        }));
        expect(fetchGitReviewData('/tmp/repo', harness.deps)?.title).toBe('Stale but useful');
        harness.advanceNow(30_001);

        expect(getCachedGitReviewData('/tmp/repo', {}, harness.deps)?.title).toBe('Stale but useful');
        expect(harness.spawnCalls).toHaveLength(1);
    });

    describe('after failed refreshes', () => {
        const openPullRequest = JSON.stringify({
            number: 42,
            reviewDecision: '',
            state: 'OPEN',
            title: 'Last known',
            url: 'https://github.com/example-owner/example-repo/pull/42'
        });

        // Renders until one spawns a refresh, then runs that refresh as its
        // detached process would, with gh failing; returns the waits between
        function failRefreshes(harness: PrCacheHarness, count: number, stepMs: number): number[] {
            const waits: number[] = [];
            for (let i = 0; i < count; i++) {
                let waited = 0;
                harness.spawnCalls.length = 0;
                const render = (): boolean => {
                    expect(getCachedGitReviewData('/tmp/repo', {}, harness.deps)?.title).toBe('Last known');
                    return harness.spawnCalls.length > 0;
                };
                while (!render()) {
                    harness.advanceNow(stepMs);
                    waited += stepMs;
                }
                waits.push(waited);
                const lockPath = harness.spawnCalls[0]?.args.at(-1) ?? '';
                harness.ghResponses.push(new Error('HTTP 502'), new Error('HTTP 502'));
                refreshGitReviewCacheFromCli('/tmp/repo', {}, lockPath, harness.deps);
                harness.ghResponses.length = 0;
            }
            return waits;
        }

        function seedStaleCache(harness: PrCacheHarness): void {
            harness.ghResponses.push(openPullRequest);
            expect(fetchGitReviewData('/tmp/repo', harness.deps)?.title).toBe('Last known');
            harness.advanceNow(30_001);
        }

        it('keeps showing the old data and backs off 30 s, doubling up to 10 min', () => {
            const harness = createHarness();
            seedStaleCache(harness);

            const waits = failRefreshes(harness, 8, 1_000);

            // The first refresh starts at once; each failure then doubles the wait
            expect(waits).toEqual([0, 30_000, 60_000, 120_000, 240_000, 480_000, 600_000, 600_000]);
        });

        it('starts no refresh while backed off, even once the last one\'s lock has expired', () => {
            const harness = createHarness();
            seedStaleCache(harness);
            failRefreshes(harness, 2, 1_000);

            // The second failure waits 60 s; the 30 s lock is no longer what holds it
            harness.spawnCalls.length = 0;
            harness.advanceNow(45_000);
            expect(getCachedGitReviewData('/tmp/repo', {}, harness.deps)?.title).toBe('Last known');
            expect(harness.spawnCalls).toHaveLength(0);
        });

        it('starts over at 30 s once a refresh succeeds', () => {
            const harness = createHarness();
            seedStaleCache(harness);
            failRefreshes(harness, 3, 1_000);

            harness.advanceNow(120_000);
            harness.spawnCalls.length = 0;
            expect(getCachedGitReviewData('/tmp/repo', {}, harness.deps)?.title).toBe('Last known');
            const lockPath = harness.spawnCalls[0]?.args.at(-1) ?? '';
            harness.ghResponses.push(openPullRequest);
            refreshGitReviewCacheFromCli('/tmp/repo', {}, lockPath, harness.deps);
            expect([...harness.cacheFiles.keys()].some(filePath => filePath.endsWith('.failed'))).toBe(false);

            harness.advanceNow(30_001);
            expect(failRefreshes(harness, 2, 1_000)).toEqual([0, 30_000]);
        });
    });

    it('recovers a stale refresh lock', () => {
        const harness = createHarness();
        expect(getCachedGitReviewData('/tmp/repo', {}, harness.deps)).toBeNull();
        expect(harness.spawnCalls).toHaveLength(1);

        harness.advanceNow(30_001);
        expect(getCachedGitReviewData('/tmp/repo', {}, harness.deps)).toBeNull();
        expect(harness.spawnCalls).toHaveLength(2);
    });

    it('reads legacy metadata cache files and upgrades them when CI is requested', () => {
        const harness = createHarness();
        const cachePath = prepareCachePath(harness);
        const legacyData = {
            number: 42,
            reviewDecision: '',
            state: 'OPEN',
            title: 'Legacy cache',
            url: 'https://github.com/example-owner/example-repo/pull/42'
        };
        harness.cacheFiles.set(cachePath, {
            content: JSON.stringify(legacyData),
            mtimeMs: harness.deps.now()
        });

        expect(getCachedGitReviewData('/tmp/repo', {}, harness.deps)).toEqual(legacyData);
        expect(harness.spawnCalls).toHaveLength(0);
        expect(getCachedGitReviewData('/tmp/repo', { includeChecks: true }, harness.deps)).toEqual(legacyData);
        expect(harness.spawnCalls).toHaveLength(1);
        expect(harness.spawnCalls[0]?.args[3]).toBe('checks');
    });

    it('accepts legacy empty negative-cache files without refreshing them while fresh', () => {
        const harness = createHarness();
        const cachePath = prepareCachePath(harness);
        harness.cacheFiles.set(cachePath, { content: '', mtimeMs: harness.deps.now() });

        expect(getCachedGitReviewData('/tmp/repo', { includeChecks: true }, harness.deps)).toBeNull();
        expect(harness.spawnCalls).toHaveLength(0);
    });

    it('records an empty CI rollup as queried so it is not fetched repeatedly', () => {
        const harness = createHarness();
        harness.ghResponses.push(JSON.stringify({
            number: 42,
            reviewDecision: '',
            state: 'OPEN',
            statusCheckRollup: [],
            title: 'No checks configured',
            url: 'https://github.com/example-owner/example-repo/pull/42'
        }));

        expect(fetchGitReviewData('/tmp/repo', harness.deps, { includeChecks: true })?.checks).toBeUndefined();
        expect(getCachedGitReviewData('/tmp/repo', { includeChecks: true }, harness.deps)?.title).toBe('No checks configured');
        expect(harness.spawnCalls).toHaveLength(0);
    });

    it('uses a different cache entry for each checked-out branch', () => {
        const harness = createHarness();
        harness.ghResponses.push(JSON.stringify({
            number: 123,
            reviewDecision: '',
            state: 'OPEN',
            title: 'First PR',
            url: 'https://github.com/owner/repo/pull/123'
        }));

        expect(fetchGitReviewData('/tmp/repo', harness.deps)).toEqual({
            number: 123,
            provider: 'gh',
            reviewDecision: '',
            state: 'OPEN',
            title: 'First PR',
            url: 'https://github.com/owner/repo/pull/123'
        });

        harness.setCurrentRef('feature/cache-b');
        harness.ghResponses.push(JSON.stringify({
            number: 456,
            reviewDecision: 'APPROVED',
            state: 'OPEN',
            title: 'Second PR',
            url: 'https://github.com/owner/repo/pull/456'
        }));

        expect(fetchGitReviewData('/tmp/repo', harness.deps)).toEqual({
            number: 456,
            provider: 'gh',
            reviewDecision: 'APPROVED',
            state: 'OPEN',
            title: 'Second PR',
            url: 'https://github.com/owner/repo/pull/456'
        });

        const writtenCachePaths = [...harness.cacheFiles.keys()];
        expect(writtenCachePaths.length).toBe(2);
        expect(writtenCachePaths[0]).not.toBe(writtenCachePaths[1]);
        const normalize = (filePath: string): string => filePath.replace(/\\/g, '/');
        expect(normalize(writtenCachePaths[0] ?? '')).toContain('/.cache/ccstatusline/git-review/git-review-');
        expect(normalize(writtenCachePaths[1] ?? '')).toContain('/.cache/ccstatusline/git-review/git-review-');

        harness.setCurrentRef('feature/cache-a');
        expect(fetchGitReviewData('/tmp/repo', harness.deps)).toEqual({
            number: 123,
            provider: 'gh',
            reviewDecision: '',
            state: 'OPEN',
            title: 'First PR',
            url: 'https://github.com/owner/repo/pull/123'
        });
        expect(harness.cacheFiles.size).toBe(2);

        const ghPrCalls = harness.execCalls.filter(
            call => call.cmd === 'gh' && call.args[0] === 'pr'
        );
        expect(ghPrCalls).toHaveLength(2);
    });

    it('fetches merge request data from glab for GitLab remotes', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('git@gitlab.com:owner/repo.git');
        harness.setGlabAvailable(true);
        harness.glabResponses.push(JSON.stringify({
            iid: 77,
            state: 'opened',
            title: 'GitLab MR',
            web_url: 'https://gitlab.com/owner/repo/-/merge_requests/77'
        }));

        expect(fetchGitReviewData('/tmp/repo', harness.deps)).toEqual({
            number: 77,
            provider: 'glab',
            reviewDecision: '',
            state: 'OPEN',
            title: 'GitLab MR',
            url: 'https://gitlab.com/owner/repo/-/merge_requests/77'
        });

        const ghCalls = harness.execCalls.filter(call => call.cmd === 'gh');
        expect(ghCalls).toHaveLength(0);
        const glabMrCalls = harness.execCalls.filter(
            call => call.cmd === 'glab' && call.args[0] === 'mr'
        );
        expect(glabMrCalls).toHaveLength(1);
    });

    it('maps glab merged state to MERGED', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('https://gitlab.example.com/owner/repo.git');
        harness.setGlabAvailable(true);
        harness.glabResponses.push(JSON.stringify({
            iid: 12,
            state: 'merged',
            title: 'Done',
            web_url: 'https://gitlab.example.com/owner/repo/-/merge_requests/12'
        }));

        const data = fetchGitReviewData('/tmp/repo', harness.deps);
        expect(data?.state).toBe('MERGED');
    });

    it('uses gh\'s default repo resolution and includes CI checks in one query', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('https://github.com/example-owner/example-repo.git');
        harness.ghResponses.push(JSON.stringify({
            number: 42,
            reviewDecision: '',
            state: 'OPEN',
            statusCheckRollup: [
                { conclusion: 'SUCCESS', status: 'COMPLETED' },
                { conclusion: '', status: 'IN_PROGRESS' }
            ],
            title: 'Standard PR',
            url: 'https://github.com/example-owner/example-repo/pull/42'
        }));

        expect(fetchGitReviewData('/tmp/repo', harness.deps, { includeChecks: true })).toEqual({
            checks: {
                failing: 0,
                jobs: [],
                pending: 1,
                state: 'pending',
                success: 1
            },
            number: 42,
            provider: 'gh',
            reviewDecision: '',
            state: 'OPEN',
            title: 'Standard PR',
            url: 'https://github.com/example-owner/example-repo/pull/42'
        });

        const ghPrCalls = harness.execCalls.filter(
            call => call.cmd === 'gh' && call.args[0] === 'pr'
        );
        expect(ghPrCalls).toHaveLength(1);
        expect(ghPrCalls[0]?.args).not.toContain('--repo');
        expect(jsonFields(ghPrCalls[0]?.args)).toBe(
            'url,number,title,state,reviewDecision,statusCheckRollup'
        );
    });

    it('retries metadata-only when gh cannot query CI checks', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('https://github.com/example-owner/example-repo.git');
        harness.ghResponses.push(new Error('statusCheckRollup is unavailable'));
        harness.ghResponses.push(JSON.stringify({
            number: 42,
            reviewDecision: 'APPROVED',
            state: 'OPEN',
            title: 'Restricted token PR',
            url: 'https://github.com/example-owner/example-repo/pull/42'
        }));

        const expected = {
            number: 42,
            provider: 'gh' as const,
            reviewDecision: 'APPROVED',
            state: 'OPEN',
            title: 'Restricted token PR',
            url: 'https://github.com/example-owner/example-repo/pull/42'
        };
        expect(fetchGitReviewData('/tmp/repo', harness.deps, { includeChecks: true })).toEqual(expected);

        const ghPrCalls = harness.execCalls.filter(
            call => call.cmd === 'gh' && call.args[0] === 'pr'
        );
        expect(ghPrCalls).toHaveLength(2);
        expect(ghPrCalls[0]?.args.slice(0, -2)).toEqual(ghPrCalls[1]?.args.slice(0, -2));
        expect(jsonFields(ghPrCalls[0]?.args)).toBe(
            'url,number,title,state,reviewDecision,statusCheckRollup'
        );
        expect(jsonFields(ghPrCalls[1]?.args)).toBe('url,number,title,state,reviewDecision');

        const cachedEntry = [...harness.cacheFiles.values()].at(0);
        expect(JSON.parse(cachedEntry?.content ?? '')).toEqual({
            checksQueried: true,
            data: expected,
            version: 1
        });

        expect(fetchGitReviewData('/tmp/repo', harness.deps, { includeChecks: true })).toEqual(expected);
        const cachedGhPrCalls = harness.execCalls.filter(
            call => call.cmd === 'gh' && call.args[0] === 'pr'
        );
        expect(cachedGhPrCalls).toHaveLength(2);
    });

    // A branch named like a flag (a planted HEAD can say `ref: refs/heads/--web`)
    // must stay an argument
    it('passes the branch to gh after --, so it can\'t become a flag', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('https://github.com/fork-owner/example-repo.git');
        harness.setCurrentRef('--web');
        harness.ghResponses.push('');
        harness.ghResponses.push('');

        fetchGitReviewData('/tmp/repo', harness.deps);

        const pinned = harness.execCalls.filter(call => call.cmd === 'gh' && call.args[0] === 'pr' && call.args.includes('--repo'));
        expect(pinned.length).toBeGreaterThan(0);
        for (const call of pinned) {
            expect(call.args.slice(-2)).toEqual(['--', '--web']);
        }
    });

    it('passes the branch to glab after --, so it can\'t become a flag', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('git@gitlab.com:fork-owner/repo.git');
        harness.setGlabAvailable(true);
        harness.setCurrentRef('--web');
        harness.glabResponses.push('');
        harness.glabResponses.push('');

        fetchGitReviewData('/tmp/repo', harness.deps);

        const pinned = harness.execCalls.filter(call => call.cmd === 'glab' && call.args[0] === 'mr' && call.args.includes('--repo'));
        expect(pinned.length).toBeGreaterThan(0);
        for (const call of pinned) {
            expect(call.args.slice(-2)).toEqual(['--', '--web']);
        }
    });

    // With a tag of the same name, `git symbolic-ref --short HEAD` says
    // `heads/<branch>`, a branch no PR is on
    it('pins gh to the branch\'s own name when a tag has the same name', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('https://github.com/fork-owner/example-repo.git');
        harness.addTag('feature/cache-a');
        harness.ghResponses.push('');
        harness.ghResponses.push('');

        fetchGitReviewData('/tmp/repo', harness.deps);

        const pinned = harness.execCalls.filter(call => call.cmd === 'gh' && call.args[0] === 'pr' && call.args.includes('--repo'));
        expect(pinned.map(call => call.args.slice(-2))).toEqual([['--', 'feature/cache-a']]);
    });

    it('pins glab to the branch\'s own name when a tag has the same name', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('git@gitlab.com:fork-owner/repo.git');
        harness.setGlabAvailable(true);
        harness.addTag('feature/cache-a');
        harness.glabResponses.push('');
        harness.glabResponses.push('');

        fetchGitReviewData('/tmp/repo', harness.deps);

        const pinned = harness.execCalls.filter(call => call.cmd === 'glab' && call.args[0] === 'mr' && call.args.includes('--repo'));
        expect(pinned.map(call => call.args.slice(-2))).toEqual([['--', 'feature/cache-a']]);
    });

    it('passes the SSH host after --, so a host named like an option stays a host', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('git@-oProxyCommand=x:owner/repo.git');

        fetchGitReviewData('/tmp/repo', harness.deps);

        const sshCalls = harness.execCalls.filter(call => call.cmd === 'ssh');
        // The remote parser lowercases hosts
        expect(sshCalls.map(call => call.args)).toEqual(sshCalls.map(() => ['-G', '--', '-oproxycommand=x']));
        expect(sshCalls.length).toBeGreaterThan(0);
    });

    it('falls back to --repo <origin> for forked GitHub repos when gh\'s default resolves elsewhere', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('https://github.com/fork-owner/example-repo.git');
        harness.ghResponses.push('');
        harness.ghResponses.push(JSON.stringify({
            number: 1,
            reviewDecision: '',
            state: 'OPEN',
            title: 'Forked PR',
            url: 'https://github.com/fork-owner/example-repo/pull/1'
        }));

        expect(fetchGitReviewData('/tmp/repo', harness.deps)).toEqual({
            number: 1,
            provider: 'gh',
            reviewDecision: '',
            state: 'OPEN',
            title: 'Forked PR',
            url: 'https://github.com/fork-owner/example-repo/pull/1'
        });

        const ghPrCalls = harness.execCalls.filter(
            call => call.cmd === 'gh' && call.args[0] === 'pr'
        );
        expect(ghPrCalls).toHaveLength(2);
        expect(ghPrCalls[0]?.args).not.toContain('--repo');
        expect(ghPrCalls[1]?.args).toContain('--repo');
        expect(ghPrCalls[1]?.args).toContain('https://github.com/fork-owner/example-repo');
        expect(ghPrCalls[1]?.args).toContain('feature/cache-a');
    });

    it('reuses the pinned PR target for the metadata-only compatibility retry', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('https://github.com/fork-owner/example-repo.git');
        harness.ghResponses.push('');
        harness.ghResponses.push(new Error('statusCheckRollup is unavailable'));
        harness.ghResponses.push(JSON.stringify({
            number: 1,
            reviewDecision: '',
            state: 'OPEN',
            title: 'Forked PR',
            url: 'https://github.com/fork-owner/example-repo/pull/1'
        }));

        expect(fetchGitReviewData('/tmp/repo', harness.deps, { includeChecks: true })).toEqual({
            number: 1,
            provider: 'gh',
            reviewDecision: '',
            state: 'OPEN',
            title: 'Forked PR',
            url: 'https://github.com/fork-owner/example-repo/pull/1'
        });

        const ghPrCalls = harness.execCalls.filter(
            call => call.cmd === 'gh' && call.args[0] === 'pr'
        );
        expect(ghPrCalls).toHaveLength(3);
        expect(withoutJsonFields(ghPrCalls[1]?.args)).toEqual(withoutJsonFields(ghPrCalls[2]?.args));
        expect(ghPrCalls[1]?.args).toContain('feature/cache-a');
        expect(ghPrCalls[1]?.args).toContain('--repo');
        expect(ghPrCalls[1]?.args).toContain('https://github.com/fork-owner/example-repo');
        expect(jsonFields(ghPrCalls[2]?.args)).toBe('url,number,title,state,reviewDecision');
    });

    it('resolves SSH host aliases before selecting GitHub and pinning --repo', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('git@mygit:owner/repo.git');
        harness.setSshHostAlias('mygit', 'github.com');
        harness.ghResponses.push('');
        harness.ghResponses.push(JSON.stringify({
            number: 1485,
            reviewDecision: '',
            state: 'OPEN',
            title: 'Alias PR',
            url: 'https://github.com/owner/repo/pull/1485'
        }));

        expect(fetchGitReviewData('/tmp/repo', harness.deps)).toEqual({
            number: 1485,
            provider: 'gh',
            reviewDecision: '',
            state: 'OPEN',
            title: 'Alias PR',
            url: 'https://github.com/owner/repo/pull/1485'
        });

        const sshCalls = harness.execCalls.filter(call => call.cmd === 'ssh');
        expect(sshCalls.length).toBeGreaterThan(0);
        expect(sshCalls.every(call => call.args.join(' ') === '-G -- mygit')).toBe(true);

        const ghAuthCalls = harness.execCalls.filter(
            call => call.cmd === 'gh' && call.args[0] === 'auth'
        );
        expect(ghAuthCalls).toHaveLength(0);

        const ghPrCalls = harness.execCalls.filter(
            call => call.cmd === 'gh' && call.args[0] === 'pr'
        );
        expect(ghPrCalls).toHaveLength(2);
        expect(ghPrCalls[0]?.args).not.toContain('--repo');
        expect(ghPrCalls[1]?.args).toContain('--repo');
        expect(ghPrCalls[1]?.args).toContain('https://github.com/owner/repo');
    });

    it('preserves canonical GitHub SSH hosts when SSH config points at a transport endpoint', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('git@github.com:owner/repo.git');
        harness.setSshHostAlias('github.com', 'ssh.github.com');
        harness.ghResponses.push('');
        harness.ghResponses.push(JSON.stringify({
            number: 1486,
            reviewDecision: '',
            state: 'OPEN',
            title: 'Canonical GitHub PR',
            url: 'https://github.com/owner/repo/pull/1486'
        }));

        expect(fetchGitReviewData('/tmp/repo', harness.deps)).toEqual({
            number: 1486,
            provider: 'gh',
            reviewDecision: '',
            state: 'OPEN',
            title: 'Canonical GitHub PR',
            url: 'https://github.com/owner/repo/pull/1486'
        });

        const sshCalls = harness.execCalls.filter(call => call.cmd === 'ssh');
        expect(sshCalls).toHaveLength(0);

        const ghPrCalls = harness.execCalls.filter(
            call => call.cmd === 'gh' && call.args[0] === 'pr'
        );
        expect(ghPrCalls).toHaveLength(2);
        expect(ghPrCalls[1]?.args).toContain('--repo');
        expect(ghPrCalls[1]?.args).toContain('https://github.com/owner/repo');
        expect(ghPrCalls[1]?.args).not.toContain('https://ssh.github.com/owner/repo');
    });

    it('falls back to --repo <origin> for forked GitLab repos when glab\'s default resolves elsewhere', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('git@gitlab.com:fork-owner/example-fork.git');
        harness.setGlabAvailable(true);
        harness.glabResponses.push('');
        harness.glabResponses.push(JSON.stringify({
            iid: 9,
            state: 'opened',
            title: 'Forked MR',
            web_url: 'https://gitlab.com/fork-owner/example-fork/-/merge_requests/9'
        }));

        expect(fetchGitReviewData('/tmp/repo', harness.deps)).toEqual({
            number: 9,
            provider: 'glab',
            reviewDecision: '',
            state: 'OPEN',
            title: 'Forked MR',
            url: 'https://gitlab.com/fork-owner/example-fork/-/merge_requests/9'
        });

        const glabMrCalls = harness.execCalls.filter(
            call => call.cmd === 'glab' && call.args[0] === 'mr'
        );
        expect(glabMrCalls).toHaveLength(2);
        expect(glabMrCalls[0]?.args).not.toContain('--repo');
        expect(glabMrCalls[1]?.args).toContain('--repo');
        expect(glabMrCalls[1]?.args).toContain('https://gitlab.com/fork-owner/example-fork');
        expect(glabMrCalls[1]?.args).toContain('feature/cache-a');
    });

    it('uses glab for unknown host when only glab is authed', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('git@git.self-hosted.example:team/repo.git');
        harness.setGlabAvailable(true);
        harness.setCliAuthedForHost('glab', 'git.self-hosted.example', true);
        harness.glabResponses.push(JSON.stringify({
            iid: 5,
            state: 'opened',
            title: 'Self-hosted MR',
            web_url: 'https://git.self-hosted.example/team/repo/-/merge_requests/5'
        }));

        expect(fetchGitReviewData('/tmp/repo', harness.deps)).toEqual({
            number: 5,
            provider: 'glab',
            reviewDecision: '',
            state: 'OPEN',
            title: 'Self-hosted MR',
            url: 'https://git.self-hosted.example/team/repo/-/merge_requests/5'
        });

        const ghPrCalls = harness.execCalls.filter(
            call => call.cmd === 'gh' && call.args[0] === 'pr'
        );
        expect(ghPrCalls).toHaveLength(0);
        const glabMrCalls = harness.execCalls.filter(
            call => call.cmd === 'glab' && call.args[0] === 'mr'
        );
        expect(glabMrCalls).toHaveLength(1);
    });

    it('preserves non-default ports when probing and pinning self-hosted GitLab repos', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('https://git.self-hosted.example:8443/team/repo.git');
        harness.setGlabAvailable(true);
        harness.setCliAuthedForHost('glab', 'git.self-hosted.example:8443', true);
        harness.glabResponses.push('');
        harness.glabResponses.push(JSON.stringify({
            iid: 8,
            state: 'opened',
            title: 'Port-hosted MR',
            web_url: 'https://git.self-hosted.example:8443/team/repo/-/merge_requests/8'
        }));

        expect(fetchGitReviewData('/tmp/repo', harness.deps)).toEqual({
            number: 8,
            provider: 'glab',
            reviewDecision: '',
            state: 'OPEN',
            title: 'Port-hosted MR',
            url: 'https://git.self-hosted.example:8443/team/repo/-/merge_requests/8'
        });

        const glabAuthCalls = harness.execCalls.filter(
            call => call.cmd === 'glab' && call.args[0] === 'auth'
        );
        expect(glabAuthCalls[0]?.args).toEqual([
            'auth',
            'status',
            '--hostname',
            'git.self-hosted.example:8443'
        ]);

        const glabMrCalls = harness.execCalls.filter(
            call => call.cmd === 'glab' && call.args[0] === 'mr'
        );
        expect(glabMrCalls).toHaveLength(2);
        expect(glabMrCalls[1]?.args).toContain('--repo');
        expect(glabMrCalls[1]?.args).toContain('https://git.self-hosted.example:8443/team/repo');
    });

    it('uses gh for unknown host when only gh is authed (no wasted glab mr calls)', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('git@git.self-hosted.example:team/repo.git');
        harness.setGlabAvailable(true);
        harness.setCliAuthedForHost('gh', 'git.self-hosted.example', true);
        harness.ghResponses.push(JSON.stringify({
            number: 7,
            reviewDecision: '',
            state: 'OPEN',
            title: 'Self-hosted GHE PR',
            url: 'https://git.self-hosted.example/team/repo/pull/7'
        }));

        expect(fetchGitReviewData('/tmp/repo', harness.deps)).toEqual({
            number: 7,
            provider: 'gh',
            reviewDecision: '',
            state: 'OPEN',
            title: 'Self-hosted GHE PR',
            url: 'https://git.self-hosted.example/team/repo/pull/7'
        });

        const glabMrCalls = harness.execCalls.filter(
            call => call.cmd === 'glab' && call.args[0] === 'mr'
        );
        expect(glabMrCalls).toHaveLength(0);
        const ghPrCalls = harness.execCalls.filter(
            call => call.cmd === 'gh' && call.args[0] === 'pr'
        );
        expect(ghPrCalls).toHaveLength(1);
    });

    it('returns null for unknown host when neither CLI is authed', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('git@git.self-hosted.example:team/repo.git');
        harness.setGlabAvailable(true);

        expect(fetchGitReviewData('/tmp/repo', harness.deps)).toBeNull();

        const glabMrCalls = harness.execCalls.filter(
            call => call.cmd === 'glab' && call.args[0] === 'mr'
        );
        expect(glabMrCalls).toHaveLength(0);
        const ghPrCalls = harness.execCalls.filter(
            call => call.cmd === 'gh' && call.args[0] === 'pr'
        );
        expect(ghPrCalls).toHaveLength(0);
        const cachedMissEntry = [...harness.cacheFiles.values()].at(0);
        expect(JSON.parse(cachedMissEntry?.content ?? '')).toEqual({
            checksQueried: true,
            data: null,
            version: 1
        });
    });

    it('prefers glab over gh for unknown host when both CLIs are authed', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('git@git.self-hosted.example:team/repo.git');
        harness.setGlabAvailable(true);
        harness.setCliAuthedForHost('glab', 'git.self-hosted.example', true);
        harness.setCliAuthedForHost('gh', 'git.self-hosted.example', true);
        harness.glabResponses.push(JSON.stringify({
            iid: 3,
            state: 'opened',
            title: 'Ambiguous MR',
            web_url: 'https://git.self-hosted.example/team/repo/-/merge_requests/3'
        }));

        expect(fetchGitReviewData('/tmp/repo', harness.deps)).toEqual({
            number: 3,
            provider: 'glab',
            reviewDecision: '',
            state: 'OPEN',
            title: 'Ambiguous MR',
            url: 'https://git.self-hosted.example/team/repo/-/merge_requests/3'
        });

        const ghPrCalls = harness.execCalls.filter(
            call => call.cmd === 'gh' && call.args[0] === 'pr'
        );
        expect(ghPrCalls).toHaveLength(0);
        const glabMrCalls = harness.execCalls.filter(
            call => call.cmd === 'glab' && call.args[0] === 'mr'
        );
        expect(glabMrCalls).toHaveLength(1);
    });

    it('keys the cache through the render context runGit without spawning git for the ref', () => {
        const harness = createHarness();
        const lockPathFromSpawn = prepareCachePath(harness) + '.lock';
        harness.execCalls.length = 0;

        const runGitCalls: string[] = [];
        const deps: GitReviewCacheDeps = {
            ...harness.deps,
            runGit: (command) => {
                runGitCalls.push(command);
                return command === 'symbolic-ref HEAD' ? 'refs/heads/feature/cache-a' : null;
            }
        };

        expect(getCachedGitReviewData('/tmp/repo', { context: { data: { cwd: '/tmp/repo' } } }, deps)).toBeNull();

        expect(runGitCalls).toEqual(['symbolic-ref HEAD']);
        expect(harness.execCalls.filter(call => call.cmd === 'git')).toEqual([]);
        // Same cache file (and so the same lock the refresh child releases)
        // as the uncached lookup.
        expect(harness.cacheFiles.has(lockPathFromSpawn)).toBe(true);
    });

    it('falls back to rev-parse through runGit on a detached HEAD', () => {
        const harness = createHarness();
        harness.setCurrentRef('');
        const lockPathFromSpawn = prepareCachePath(harness) + '.lock';

        const runGitCalls: string[] = [];
        const deps: GitReviewCacheDeps = {
            ...harness.deps,
            runGit: (command) => {
                runGitCalls.push(command);
                return command === 'rev-parse --short HEAD' ? 'abc123' : null;
            }
        };

        getCachedGitReviewData('/tmp/repo', { context: {} }, deps);

        expect(runGitCalls).toEqual(['symbolic-ref HEAD', 'rev-parse --short HEAD']);
        expect(harness.cacheFiles.has(lockPathFromSpawn)).toBe(true);
    });

    // The refresh child writes the cache file of the branch's own name, so the
    // render must read that one, not the file of "heads/<branch>"
    it('keys the cache through runGit by the branch\'s own name when a tag has the same name', () => {
        const harness = createHarness();
        harness.addTag('feature/cache-a');
        const lockPathFromSpawn = prepareCachePath(harness) + '.lock';

        const deps: GitReviewCacheDeps = {
            ...harness.deps,
            runGit: (command) => {
                // As git prints it when a tag shadows the branch
                if (command === 'symbolic-ref HEAD')
                    return 'refs/heads/feature/cache-a';
                if (command === 'symbolic-ref --short HEAD')
                    return 'heads/feature/cache-a';
                return null;
            }
        };

        getCachedGitReviewData('/tmp/repo', { context: { data: { cwd: '/tmp/repo' } } }, deps);

        expect(harness.cacheFiles.has(lockPathFromSpawn)).toBe(true);
    });
});

describe('computeCiRollup jobs', () => {
    it('names the jobs, worst first, each once, without skipped ones', () => {
        expect(computeCiRollup([
            { name: 'Lint', status: 'COMPLETED', conclusion: 'SUCCESS' },
            { name: 'Test', status: 'COMPLETED', conclusion: 'SUCCESS' },
            { name: 'Test', status: 'IN_PROGRESS', conclusion: '' },
            { name: 'Publish', status: 'COMPLETED', conclusion: 'SKIPPED' },
            { context: 'ci/legacy', state: 'FAILURE' }
        ])).toEqual({
            state: 'failing',
            failing: 1,
            pending: 1,
            success: 2,
            jobs: [
                { name: 'ci/legacy', state: 'failing' },
                { name: 'Test', state: 'pending' },
                { name: 'Lint', state: 'passing' }
            ]
        });
    });

    it('keeps control characters out of a name', () => {
        expect(computeCiRollup([{ name: 'Te\u001b[31mst\n', status: 'COMPLETED', conclusion: 'SUCCESS' }])?.jobs)
            .toEqual([{ name: 'Te [31mst', state: 'passing' }]);
    });
});

describe('CI checks of a pushed commit', () => {
    const COMMIT = 'a'.repeat(40);
    const NO_PR = [new Error('no pull requests found'), new Error('no pull requests found')];
    const commitResponse = (nodes: unknown[] | null) => JSON.stringify({ data: { repository: { object: { statusCheckRollup: nodes === null ? null : { contexts: { nodes } } } } } });
    const passing = { name: 'Test', status: 'COMPLETED', conclusion: 'SUCCESS' };
    const failing = { name: 'Test', status: 'COMPLETED', conclusion: 'FAILURE' };
    const pullRequest = (state: string) => JSON.stringify({ number: 42, url: 'https://github.com/o/r/pull/42', title: 't', state, reviewDecision: '', statusCheckRollup: [failing] });

    function createPushedHarness(): PrCacheHarness {
        const harness = createHarness();
        harness.setOriginRemoteUrl('git@github.com:example-owner/example-repo.git');
        harness.setPushedCommit(COMMIT);
        return harness;
    }

    const refresh = (harness: PrCacheHarness) => fetchGitReviewData('/tmp/repo', harness.deps, { includeChecks: true });
    const checks = (harness: PrCacheHarness) => getCachedGitCiChecks('/tmp/repo', {}, harness.deps);
    const apiCalls = (harness: PrCacheHarness) => harness.execCalls.filter(call => call.cmd === 'gh' && call.args[0] === 'api');

    it('shows them when the branch has no pull request', () => {
        const harness = createPushedHarness();
        harness.ghResponses.push(...NO_PR);
        harness.commitResponses.push(commitResponse([passing]));

        expect(refresh(harness)).toBeNull();

        expect(checks(harness)).toEqual({ state: 'passing', failing: 0, pending: 0, success: 1, jobs: [{ name: 'Test', state: 'passing' }] });
        expect(harness.spawnCalls).toHaveLength(0);
        const [call] = apiCalls(harness);
        expect(call?.args.slice(0, 4)).toEqual(['api', 'graphql', '--hostname', 'github.com']);
        expect(call?.args).toEqual(expect.arrayContaining(['owner=example-owner', 'name=example-repo', `oid=${COMMIT}`]));
        expect(gitConfigFromEnv(call?.env).length).toBeGreaterThan(0);
    });

    it('leaves them out for an open pull request, whose checks count', () => {
        const harness = createPushedHarness();
        harness.ghResponses.push(pullRequest('OPEN'));

        refresh(harness);

        expect(checks(harness)?.state).toBe('failing');
        expect(apiCalls(harness)).toHaveLength(0);
        expect(harness.spawnCalls).toHaveLength(0);
    });

    it('prefers them to a merged pull request\'s, which stand in when the commit has none', () => {
        const harness = createPushedHarness();
        harness.ghResponses.push(pullRequest('MERGED'));
        harness.commitResponses.push(commitResponse([passing]));
        refresh(harness);
        expect(checks(harness)?.state).toBe('passing');

        const without = createPushedHarness();
        without.ghResponses.push(pullRequest('MERGED'));
        without.commitResponses.push(commitResponse(null));
        refresh(without);
        expect(checks(without)?.state).toBe('failing');
    });

    it('is null for a commit GitHub ran nothing on, or doesn\'t know', () => {
        for (const response of [commitResponse(null), commitResponse([]), JSON.stringify({ data: { repository: { object: null } } })]) {
            const harness = createPushedHarness();
            harness.ghResponses.push(...NO_PR);
            harness.commitResponses.push(response);
            refresh(harness);
            expect(checks(harness)).toBeNull();
            expect(harness.spawnCalls).toHaveLength(0);
        }
    });

    it('keeps the last ones when a lookup fails', () => {
        const harness = createPushedHarness();
        harness.ghResponses.push(...NO_PR);
        harness.commitResponses.push(commitResponse([passing]));
        refresh(harness);

        harness.advanceNow(31_000);
        harness.ghResponses.push(...NO_PR);
        harness.commitResponses.push(new Error('HTTP 502'));
        refresh(harness);

        expect(checks(harness)?.state).toBe('passing');
    });

    it('isn\'t looked up for Git PR alone, and is once Git CI Status asks', () => {
        const harness = createPushedHarness();
        harness.ghResponses.push(...NO_PR);
        fetchGitReviewData('/tmp/repo', harness.deps);
        expect(apiCalls(harness)).toHaveLength(0);

        expect(checks(harness)).toBeNull();
        expect(harness.spawnCalls).toHaveLength(1);
    });

    it('isn\'t looked up without a pushed commit or on GitLab', () => {
        const unpushed = createHarness();
        unpushed.setOriginRemoteUrl('https://github.com/example-owner/example-repo.git');
        unpushed.ghResponses.push(...NO_PR);
        refresh(unpushed);

        const gitlab = createPushedHarness();
        gitlab.setOriginRemoteUrl('https://gitlab.com/example-owner/example-repo.git');
        gitlab.setGlabAvailable(true);
        refresh(gitlab);

        expect(apiCalls(unpushed)).toHaveLength(0);
        expect(apiCalls(gitlab)).toHaveLength(0);
    });
});

describe('git lookups of one refresh', () => {
    const gitCalls = (harness: PrCacheHarness, command: string) => harness.execCalls.filter(call => call.cmd === 'git' && gitCommandOf(call.args).startsWith(command));

    it('ask git for origin and the branch once each, with checks', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('git@github.com:example-owner/example-repo.git');
        harness.setPushedCommit('a'.repeat(40));
        harness.ghResponses.push(new Error('no pull requests found'), new Error('no pull requests found'));

        fetchGitReviewData('/tmp/repo', harness.deps, { includeChecks: true });

        expect(gitCalls(harness, 'remote get-url')).toHaveLength(1);
        expect(gitCalls(harness, 'symbolic-ref')).toHaveLength(1);
    });

    it('ask again on the next refresh', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('git@github.com:example-owner/example-repo.git');
        harness.ghResponses.push(new Error('none'), new Error('none'), new Error('none'), new Error('none'));

        fetchGitReviewData('/tmp/repo', harness.deps);
        harness.advanceNow(60_000);
        fetchGitReviewData('/tmp/repo', harness.deps);

        expect(gitCalls(harness, 'remote get-url')).toHaveLength(2);
    });

    it('ask neither gh nor glab when origin is a path on this machine', () => {
        const harness = createHarness();
        harness.setOriginRemoteUrl('/home/user/repos/project');
        harness.setGlabAvailable(true);

        expect(fetchGitReviewData('/tmp/repo', harness.deps, { includeChecks: true })).toBeNull();

        expect(harness.execCalls.filter(call => call.cmd === 'gh' || call.cmd === 'glab')).toHaveLength(0);
        expect(gitCalls(harness, 'merge-base')).toHaveLength(0);
    });
});

describe('isLocalRemoteUrl', () => {
    it.each(['/srv/git/repo', './repo', '../repo', '..', '~/repos/x', 'file:///srv/git/repo.git', 'C:\\repos\\x', 'C:/repos/x'])('takes %s as on this machine', (url) => {
        expect(isLocalRemoteUrl(url)).toBe(true);
    });

    it.each(['git@github.com:owner/repo.git', 'https://gitlab.com/owner/repo', 'ssh://git@host:2222/owner/repo.git', 'myhost:owner/repo.git'])('takes %s as a remote', (url) => {
        expect(isLocalRemoteUrl(url)).toBe(false);
    });
});
