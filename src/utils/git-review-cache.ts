import {
    execFileSync,
    spawn
} from 'node:child_process';
import { createHash } from 'node:crypto';
import {
    closeSync,
    existsSync,
    mkdirSync,
    openSync,
    readFileSync,
    renameSync,
    statSync,
    unlinkSync,
    writeFileSync
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { RenderContext } from '../types/RenderContext';

import {
    getVisibleWidth,
    truncateStyledText
} from './ansi';
import { writeFileAtomic } from './atomic-write';
import { resolveExecutable } from './executable-path';
import { runGit } from './git';
import {
    GIT_HARDENING_ARGS,
    withGitHardeningEnv
} from './git-hardening';
import { parseRemoteUrl } from './git-remote';

export type GitReviewProvider = 'gh' | 'glab';

export type GitCiState = 'passing' | 'failing' | 'pending';

export interface GitCiJob {
    name: string;
    state: GitCiState;
}

export interface GitCiChecks {
    state: GitCiState;
    // The jobs by name, without skipped ones; not in a cache from before 2.34.0
    jobs?: GitCiJob[];
    failing: number;
    pending: number;
    success: number;
}

export interface GitReviewData {
    number: number;
    url: string;
    title: string;
    state: string;
    reviewDecision: string;
    provider?: GitReviewProvider;
    checks?: GitCiChecks;
}

export interface GitReviewFetchOptions { includeChecks?: boolean }

export interface GitReviewCachedOptions extends GitReviewFetchOptions {
    // The widget's render context. When given, the branch/HEAD lookup that
    // keys the cache goes through git.ts's cached runGit (shared with the
    // git-branch and git-sha widgets) instead of spawning git every render.
    context?: RenderContext;
}

interface StoredGitReviewCache {
    version: 1;
    data: GitReviewData | null;
    checksQueried: boolean;
    // The pushed commit's checks, looked up when no pull request is open: null
    // when it has none, left out when they were not looked up
    commitChecks?: GitCiChecks | null;
}

interface CachedGitReviewData {
    data: GitReviewData | null;
    checksQueried: boolean;
    commitChecks?: GitCiChecks | null;
    stale: boolean;
}

type CiCheckKind = 'success' | 'failed' | 'pending' | 'ignored';

function readField(entry: Record<string, unknown>, key: string): string {
    const value = entry[key];
    return typeof value === 'string' ? value.toUpperCase() : '';
}

// Classify a single gh statusCheckRollup entry. CheckRun entries carry a
// `status` (COMPLETED once done) plus a `conclusion`; older StatusContext
// entries carry only a `state`. NEUTRAL/SKIPPED are non-blocking noise and
// map to `ignored` so they drop out of the displayed counts.
function classifyCheck(entry: Record<string, unknown>): CiCheckKind {
    if (typeof entry.status === 'string') {
        if (entry.status.toUpperCase() !== 'COMPLETED')
            return 'pending';
        const conclusion = readField(entry, 'conclusion');
        if (conclusion === 'SUCCESS')
            return 'success';
        if (conclusion === 'NEUTRAL' || conclusion === 'SKIPPED')
            return 'ignored';
        return 'failed';
    }
    const state = readField(entry, 'state');
    if (state === 'SUCCESS')
        return 'success';
    if (state === 'PENDING' || state === 'EXPECTED')
        return 'pending';
    return 'failed';
}

const JOB_STATES: Record<Exclude<CiCheckKind, 'ignored'>, GitCiState> = {
    failed: 'failing',
    pending: 'pending',
    success: 'passing'
};
const JOB_STATE_ORDER: readonly GitCiState[] = ['failing', 'pending', 'passing'];

// A check's name (a StatusContext has a context instead), in printable
// characters only: whoever can edit a workflow picks it
function getJobName(entry: Record<string, unknown>): string {
    const name = [entry.name, entry.context].find(value => typeof value === 'string' && value !== '');
    return typeof name === 'string' ? name.replace(/\p{C}+/gu, ' ').trim() : '';
}

// One job per name, in its worst state: a commit pushed to a branch and a tag
// has run the same jobs twice
function addJob(jobs: GitCiJob[], name: string, state: GitCiState): void {
    const known = jobs.find(job => job.name === name);
    if (!known) {
        jobs.push({ name, state });
    } else if (JOB_STATE_ORDER.indexOf(state) < JOB_STATE_ORDER.indexOf(known.state)) {
        known.state = state;
    }
}

export function computeCiRollup(rollup: unknown): GitCiChecks | null {
    if (!Array.isArray(rollup) || rollup.length === 0)
        return null;

    let failing = 0;
    let pending = 0;
    let success = 0;
    let seen = 0;
    const jobs: GitCiJob[] = [];
    for (const entry of rollup) {
        if (typeof entry !== 'object' || entry === null)
            continue;
        seen++;
        const kind = classifyCheck(entry as Record<string, unknown>);
        if (kind === 'failed')
            failing++;
        else if (kind === 'pending')
            pending++;
        else if (kind === 'success')
            success++;

        const name = getJobName(entry as Record<string, unknown>);
        if (kind !== 'ignored' && name !== '')
            addJob(jobs, name, JOB_STATES[kind]);
    }

    if (seen === 0)
        return null;

    const state: GitCiState = failing > 0 ? 'failing' : pending > 0 ? 'pending' : 'passing';
    jobs.sort((a, b) => JOB_STATE_ORDER.indexOf(a.state) - JOB_STATE_ORDER.indexOf(b.state));
    return { state, failing, pending, success, jobs };
}

const GIT_REVIEW_CACHE_TTL = 30_000;
const CLI_TIMEOUT = 5_000;
const REFRESH_LOCK_STALE_MS = 30_000;
// After a failed refresh the next waits this long, doubling with each failure
// in a row up to REFRESH_BACKOFF_MAX_MS
const REFRESH_BACKOFF_BASE_MS = 30_000;
const REFRESH_BACKOFF_MAX_MS = 600_000;
const DEFAULT_TITLE_MAX_WIDTH = 30;
const GH_PR_METADATA_FIELDS = 'url,number,title,state,reviewDecision';
const GH_PR_WITH_CHECKS_FIELDS = `${GH_PR_METADATA_FIELDS},statusCheckRollup`;
export const GIT_REVIEW_REFRESH_FLAG = '--internal-refresh-git-review-cache';

export interface GitReviewCacheDeps {
    closeSync: typeof closeSync;
    execFileSync: typeof execFileSync;
    existsSync: typeof existsSync;
    getExecPath: () => string;
    mkdirSync: typeof mkdirSync;
    openSync: typeof openSync;
    readFileSync: typeof readFileSync;
    renameSync: typeof renameSync;
    getScriptPath: () => string | undefined;
    spawn: typeof spawn;
    statSync: typeof statSync;
    unlinkSync: typeof unlinkSync;
    writeFileSync: typeof writeFileSync;
    getHomedir: typeof os.homedir;
    now: typeof Date.now;
    runGit?: typeof runGit;
    // One refresh's git answers by command, so a lookup asked by several steps
    // (origin's URL, the branch) starts git once
    gitAnswers?: Map<string, string>;
}

const DEFAULT_GIT_REVIEW_CACHE_DEPS: GitReviewCacheDeps = {
    closeSync,
    execFileSync,
    existsSync,
    getExecPath: () => process.execPath,
    mkdirSync,
    openSync,
    readFileSync,
    renameSync,
    getScriptPath: () => process.argv[1],
    spawn,
    statSync,
    unlinkSync,
    writeFileSync,
    getHomedir: os.homedir,
    now: Date.now,
    runGit
};

function getCacheDir(deps: GitReviewCacheDeps): string {
    return path.join(deps.getHomedir(), '.cache', 'ccstatusline');
}

function getGitReviewCacheDir(deps: GitReviewCacheDeps): string {
    return path.join(getCacheDir(deps), 'git-review');
}

function runGitForCache(args: string[], cwd: string, deps: GitReviewCacheDeps): string {
    const key = `${cwd}\0${args.join('\0')}`;
    const known = deps.gitAnswers?.get(key);
    if (known !== undefined) {
        return known;
    }
    let answer = '';
    try {
        answer = deps.execFileSync(resolveExecutable('git'), [...GIT_HARDENING_ARGS, ...args], {
            encoding: 'utf8',
            stdio: ['pipe', 'pipe', 'ignore'],
            cwd,
            timeout: CLI_TIMEOUT,
            windowsHide: true
        }).trim();
    } catch {
        // Not a repository, no such ref or remote: an empty answer
    }
    deps.gitAnswers?.set(key, answer);
    return answer;
}

const BRANCH_REF_PREFIX = 'refs/heads/';

// Read from the full ref, since --short turns it into "heads/<name>" when a
// tag has the same name, and no PR is on a branch by that name
function toBranchName(ref: string): string | null {
    const branch = ref.startsWith(BRANCH_REF_PREFIX) ? ref.slice(BRANCH_REF_PREFIX.length) : ref;
    return branch.length > 0 ? branch : null;
}

function getCurrentBranch(cwd: string, deps: GitReviewCacheDeps): string | null {
    return toBranchName(runGitForCache(['symbolic-ref', 'HEAD'], cwd, deps));
}

function getCacheRef(cwd: string, deps: GitReviewCacheDeps): string {
    const branch = getCurrentBranch(cwd, deps);
    if (branch) {
        return `branch:${branch}`;
    }

    const head = runGitForCache(['rev-parse', '--short', 'HEAD'], cwd, deps);
    if (head.length > 0) {
        return `head:${head}`;
    }

    return 'unknown';
}

// Same ref as getCacheRef (which the refresh child still uses to derive the
// lock path it may release), read through the render's cached git commands.
function getCacheRefFromContext(context: RenderContext, cwd: string, deps: GitReviewCacheDeps): string {
    if (!deps.runGit) {
        return getCacheRef(cwd, deps);
    }

    const branch = toBranchName(deps.runGit('symbolic-ref HEAD', context)?.trim() ?? '');
    if (branch) {
        return `branch:${branch}`;
    }

    const head = deps.runGit('rev-parse --short HEAD', context)?.trim() ?? '';
    if (head.length > 0) {
        return `head:${head}`;
    }

    return 'unknown';
}

function getCachePath(cwd: string, ref: string, deps: GitReviewCacheDeps): string {
    const hash = createHash('sha256')
        .update(cwd)
        .update('\0')
        .update(ref)
        .digest('hex')
        .slice(0, 16);
    return path.join(getGitReviewCacheDir(deps), `git-review-${hash}.json`);
}

function isGitReviewData(value: unknown): value is GitReviewData {
    if (typeof value !== 'object' || value === null) {
        return false;
    }
    const candidate = value as Partial<GitReviewData>;
    return typeof candidate.number === 'number' && typeof candidate.url === 'string';
}

function decodeCache(content: string): Omit<CachedGitReviewData, 'stale'> | 'miss' {
    if (content.length === 0) {
        // v2.2.24 and earlier represented a cached "no PR" result as an
        // empty file. A missing PR also implies that no CI checks can exist.
        return { data: null, checksQueried: true, commitChecks: null };
    }

    const parsed = JSON.parse(content) as unknown;
    if (typeof parsed === 'object' && parsed !== null) {
        const stored = parsed as Partial<StoredGitReviewCache>;
        if (stored.version === 1
            && typeof stored.checksQueried === 'boolean'
            && (stored.data === null || isGitReviewData(stored.data))) {
            return {
                data: stored.data,
                checksQueried: stored.data === null || stored.checksQueried,
                commitChecks: stored.commitChecks
            };
        }
    }

    if (isGitReviewData(parsed)) {
        // Legacy cache files stored GitReviewData directly. The presence of
        // checks proves the old lookup included CI data; absence is treated
        // as metadata-only because an empty rollup was previously omitted.
        return {
            data: parsed,
            checksQueried: parsed.checks !== undefined
        };
    }

    return 'miss';
}

function readCache(cachePath: string, deps: GitReviewCacheDeps): CachedGitReviewData | 'miss' {
    try {
        if (!deps.existsSync(cachePath)) {
            return 'miss';
        }
        const age = deps.now() - deps.statSync(cachePath).mtimeMs;
        const content = deps.readFileSync(cachePath, 'utf-8').trim();
        const decoded = decodeCache(content);
        if (decoded === 'miss') {
            return 'miss';
        }
        return {
            ...decoded,
            stale: age > GIT_REVIEW_CACHE_TTL
        };
    } catch {
        return 'miss';
    }
}

function writeCache(
    cachePath: string,
    data: GitReviewData | null,
    checksQueried: boolean,
    deps: GitReviewCacheDeps,
    commitChecks?: GitCiChecks | null
): void {
    try {
        const cacheDir = getGitReviewCacheDir(deps);
        if (!deps.existsSync(cacheDir)) {
            deps.mkdirSync(cacheDir, { recursive: true });
        }
        const stored: StoredGitReviewCache = {
            version: 1,
            data,
            checksQueried: data === null || checksQueried,
            commitChecks
        };
        writeFileAtomic(cachePath, JSON.stringify(stored), {}, deps);
        clearRefreshFailure(cachePath, deps);
    } catch {
        // Best-effort caching
    }
}

interface RefreshFailure {
    failures: number;
    failedAt: number;
}

// Beside the cache, which a failed refresh leaves as it was: its age is what
// tells a render that the data is stale
function getRefreshFailurePath(cachePath: string): string {
    return `${cachePath}.failed`;
}

function readRefreshFailure(cachePath: string, deps: GitReviewCacheDeps): RefreshFailure | null {
    try {
        const parsed = JSON.parse(deps.readFileSync(getRefreshFailurePath(cachePath), 'utf-8')) as Partial<RefreshFailure> | null;
        if (typeof parsed?.failures === 'number' && parsed.failures >= 1 && typeof parsed.failedAt === 'number') {
            return { failures: parsed.failures, failedAt: parsed.failedAt };
        }
    } catch {
        // No failure recorded
    }
    return null;
}

function recordRefreshFailure(cachePath: string, deps: GitReviewCacheDeps): void {
    const failures = (readRefreshFailure(cachePath, deps)?.failures ?? 0) + 1;
    try {
        writeFileAtomic(getRefreshFailurePath(cachePath), JSON.stringify({ failures, failedAt: deps.now() }), {}, deps);
    } catch {
        // Best-effort: without it the next render retries sooner
    }
}

function clearRefreshFailure(cachePath: string, deps: GitReviewCacheDeps): void {
    try {
        deps.unlinkSync(getRefreshFailurePath(cachePath));
    } catch {
        // None recorded
    }
}

function isRefreshBackedOff(cachePath: string, deps: GitReviewCacheDeps): boolean {
    const failure = readRefreshFailure(cachePath, deps);
    if (!failure) {
        return false;
    }
    const backoffMs = Math.min(REFRESH_BACKOFF_BASE_MS * 2 ** (failure.failures - 1), REFRESH_BACKOFF_MAX_MS);
    const elapsed = deps.now() - failure.failedAt;
    // A failure dated ahead of now was recorded under a clock since set back
    return elapsed >= 0 && elapsed < backoffMs;
}

function getOriginUrl(cwd: string, deps: GitReviewCacheDeps): string | null {
    const url = runGitForCache(['remote', 'get-url', '--', 'origin'], cwd, deps);
    return url.length > 0 ? url : null;
}

function isSshRemoteUrl(url: string): boolean {
    const trimmed = url.trim().toLowerCase();
    return trimmed.startsWith('ssh://') || !trimmed.includes('://');
}

function resolveSshHostAlias(host: string, deps: GitReviewCacheDeps): string {
    try {
        // After `--`, a host named like an option (`-oProxyCommand=…`) stays a host
        const output = deps.execFileSync(resolveExecutable('ssh'), ['-G', '--', host], {
            encoding: 'utf8',
            stdio: ['pipe', 'pipe', 'ignore'],
            timeout: CLI_TIMEOUT,
            windowsHide: true
        }).trim();

        for (const line of output.split(/\r?\n/)) {
            const match = /^hostname\s+(.+)$/i.exec(line.trim());
            if (match?.[1]) {
                return match[1].toLowerCase();
            }
        }
    } catch {
        // Leave the parsed remote host unchanged when ssh is unavailable or
        // cannot resolve the alias.
    }

    return host.toLowerCase();
}

function getNamedForgeProvider(host: string): GitReviewProvider | null {
    if (host.includes('github')) {
        return 'gh';
    }
    if (host.includes('gitlab')) {
        return 'glab';
    }
    return null;
}

function getEffectiveRemoteHost(url: string, host: string, deps: GitReviewCacheDeps): string {
    const normalizedHost = host.toLowerCase();
    if (!isSshRemoteUrl(url) || getNamedForgeProvider(normalizedHost)) {
        return normalizedHost;
    }

    return resolveSshHostAlias(normalizedHost, deps);
}

function getOriginHost(cwd: string, deps: GitReviewCacheDeps): string | null {
    const url = getOriginUrl(cwd, deps);
    if (!url) {
        return null;
    }
    const parsed = parseRemoteUrl(url);
    return parsed ? getEffectiveRemoteHost(url, parsed.host, deps) : null;
}

function toHttpsRepoRef(url: string, deps: GitReviewCacheDeps): string | null {
    const parsed = parseRemoteUrl(url);
    if (!parsed) {
        return null;
    }
    return `https://${getEffectiveRemoteHost(url, parsed.host, deps)}/${parsed.owner}/${parsed.repo}`;
}

function getOriginRepoRef(cwd: string, deps: GitReviewCacheDeps): string | null {
    const url = getOriginUrl(cwd, deps);
    return url ? toHttpsRepoRef(url, deps) : null;
}

// An origin on this machine (a path or file:// URL), which no forge serves
export function isLocalRemoteUrl(url: string): boolean {
    return /^(?:\/|\.\.?(?:\/|\\|$)|~|file:\/\/|[A-Za-z]:[\\/])/.test(url.trim());
}

// Self-hosted hosts that name neither forge are resolved by probing each CLI's
// `auth status --hostname <host>` and keeping those that are authed. An origin
// on this machine has no pull requests to find, so neither CLI is asked.
function getProviderCandidates(cwd: string, deps: GitReviewCacheDeps): GitReviewProvider[] {
    const url = getOriginUrl(cwd, deps);
    if (url && isLocalRemoteUrl(url)) {
        return [];
    }
    const host = getOriginHost(cwd, deps);
    if (!host) {
        return ['gh', 'glab'];
    }
    const namedForgeProvider = getNamedForgeProvider(host);
    if (namedForgeProvider) {
        return [namedForgeProvider];
    }
    const authed: GitReviewProvider[] = [];
    if (isCliAuthedForHost('glab', host, deps)) {
        authed.push('glab');
    }
    if (isCliAuthedForHost('gh', host, deps)) {
        authed.push('gh');
    }
    return authed;
}

class GitReviewDeadlineError extends Error {}

function getRemainingTimeout(deadline: number, deps: GitReviewCacheDeps): number {
    const remaining = deadline - deps.now();
    if (remaining <= 0) {
        throw new GitReviewDeadlineError('Git review lookup deadline exceeded');
    }
    return Math.max(1, Math.min(CLI_TIMEOUT, remaining));
}

function isCliAvailable(cli: GitReviewProvider, deadline: number, deps: GitReviewCacheDeps): boolean {
    try {
        deps.execFileSync(resolveExecutable(cli), ['--version'], {
            stdio: ['pipe', 'pipe', 'ignore'],
            timeout: getRemainingTimeout(deadline, deps),
            windowsHide: true
        });
        return true;
    } catch {
        return false;
    }
}

function isCliAuthedForHost(cli: GitReviewProvider, host: string, deps: GitReviewCacheDeps): boolean {
    try {
        deps.execFileSync(resolveExecutable(cli), ['auth', 'status', '--hostname', host], {
            stdio: ['pipe', 'pipe', 'ignore'],
            timeout: CLI_TIMEOUT,
            windowsHide: true
        });
        return true;
    } catch {
        return false;
    }
}

function mapGlabState(state: string): string {
    if (state === 'opened')
        return 'OPEN';
    if (state === 'closed')
        return 'CLOSED';
    if (state === 'merged')
        return 'MERGED';
    if (state === 'locked')
        return 'LOCKED';
    return state.toUpperCase();
}

function errorText(error: unknown): string {
    if (!(error instanceof Error)) {
        return '';
    }

    const stderr = 'stderr' in error
        ? (error as Error & { stderr?: Buffer | string }).stderr
        : undefined;
    const stderrText = Buffer.isBuffer(stderr) ? stderr.toString('utf8') : (stderr ?? '');
    return `${error.message}\n${stderrText}`.toLowerCase();
}

function isCiFieldUnavailableError(error: unknown): boolean {
    const text = errorText(error);
    return text.includes('statuscheckrollup')
        || text.includes('resource not accessible by integration');
}

// `branch` goes after `--`: a branch named like a flag (a planted HEAD can name
// one `--web`) must stay an argument
function queryGhPr(
    cwd: string,
    args: string[],
    branch: string | null,
    fields: string,
    deadline: number,
    deps: GitReviewCacheDeps
): Record<string, unknown> | null {
    const output = deps.execFileSync(
        resolveExecutable('gh'),
        [...args, '--json', fields, ...(branch ? ['--', branch] : [])],
        {
            encoding: 'utf8',
            stdio: ['pipe', 'pipe', 'pipe'],
            cwd,
            // gh runs git in the repository too
            env: withGitHardeningEnv(process.env),
            timeout: getRemainingTimeout(deadline, deps),
            windowsHide: true
        }
    ).trim();

    if (output.length === 0) {
        return null;
    }

    return JSON.parse(output) as Record<string, unknown>;
}

function fetchFromGh(
    cwd: string,
    repoRef: string | null,
    includeChecks: boolean,
    deadline: number,
    deps: GitReviewCacheDeps
): GitReviewData | null {
    const args = ['pr', 'view'];
    let branch: string | null = null;
    if (repoRef) {
        // `--repo` disables branch auto-resolution, so pass the branch explicitly.
        branch = getCurrentBranch(cwd, deps);
        if (!branch) {
            return null;
        }
        args.push('--repo', repoRef);
    }

    let parsed: Record<string, unknown> | null;
    if (includeChecks) {
        try {
            parsed = queryGhPr(cwd, args, branch, GH_PR_WITH_CHECKS_FIELDS, deadline, deps);
        } catch (error) {
            if (!isCiFieldUnavailableError(error)) {
                throw error;
            }
            parsed = queryGhPr(cwd, args, branch, GH_PR_METADATA_FIELDS, deadline, deps);
        }
    } else {
        parsed = queryGhPr(cwd, args, branch, GH_PR_METADATA_FIELDS, deadline, deps);
    }

    if (!parsed) {
        return null;
    }
    if (typeof parsed.number !== 'number' || typeof parsed.url !== 'string') {
        return null;
    }
    return {
        number: parsed.number,
        url: parsed.url,
        title: typeof parsed.title === 'string' ? parsed.title : '',
        state: typeof parsed.state === 'string' ? parsed.state : '',
        reviewDecision: typeof parsed.reviewDecision === 'string' ? parsed.reviewDecision : '',
        provider: 'gh',
        checks: computeCiRollup(parsed.statusCheckRollup) ?? undefined
    };
}

function fetchFromGlab(
    cwd: string,
    repoRef: string | null,
    deadline: number,
    deps: GitReviewCacheDeps
): GitReviewData | null {
    const args = ['mr', 'view', '--output', 'json'];
    if (repoRef) {
        // `--repo` disables branch auto-resolution, so pass the branch explicitly,
        // after `--` so a branch named like a flag stays an argument.
        const branch = getCurrentBranch(cwd, deps);
        if (!branch) {
            return null;
        }
        args.push('--repo', repoRef, '--', branch);
    }

    const output = deps.execFileSync(
        resolveExecutable('glab'),
        args,
        {
            encoding: 'utf8',
            stdio: ['pipe', 'pipe', 'ignore'],
            cwd,
            // glab runs git in the repository too
            env: withGitHardeningEnv(process.env),
            timeout: getRemainingTimeout(deadline, deps),
            windowsHide: true
        }
    ).trim();

    if (output.length === 0) {
        return null;
    }

    const parsed = JSON.parse(output) as Record<string, unknown>;
    if (typeof parsed.iid !== 'number' || typeof parsed.web_url !== 'string') {
        return null;
    }
    return {
        number: parsed.iid,
        url: parsed.web_url,
        title: typeof parsed.title === 'string' ? parsed.title : '',
        state: typeof parsed.state === 'string' ? mapGlabState(parsed.state) : '',
        reviewDecision: '',
        provider: 'glab'
    };
}

// First try the CLI's own repo resolution, then fall back to pinning `--repo`
// to origin. The pinned pass catches forks where the CLI resolves to upstream.
function fetchFromProvider(
    provider: GitReviewProvider,
    cwd: string,
    repoRef: string | null,
    includeChecks: boolean,
    deadline: number,
    deps: GitReviewCacheDeps
): GitReviewData | null {
    const fetch = (targetRepoRef: string | null): GitReviewData | null => provider === 'gh'
        ? fetchFromGh(cwd, targetRepoRef, includeChecks, deadline, deps)
        : fetchFromGlab(cwd, targetRepoRef, deadline, deps);

    try {
        const unpinned = fetch(null);
        if (unpinned) {
            return unpinned;
        }
    } catch { /* fall through */ }

    if (repoRef) {
        return fetch(repoRef);
    }
    return null;
}

// The newest commit of this branch that is pushed: the last one it shares with
// its upstream branch, or HEAD when it has none (a detached tag)
function getPushedCommit(cwd: string, deps: GitReviewCacheDeps): string | null {
    const commit = runGitForCache(['merge-base', 'HEAD', '@{upstream}'], cwd, deps)
        || runGitForCache(['rev-parse', 'HEAD'], cwd, deps);
    return /^[0-9a-f]{40,64}$/.test(commit) ? commit : null;
}

const COMMIT_CHECKS_QUERY = `query($owner: String!, $name: String!, $oid: GitObjectID!) {
  repository(owner: $owner, name: $name) {
    object(oid: $oid) {
      ... on Commit {
        statusCheckRollup {
          contexts(first: 100) {
            nodes {
              ... on CheckRun { name status conclusion }
              ... on StatusContext { context state }
            }
          }
        }
      }
    }
  }
}`;

interface CommitChecksResponse { data?: { repository?: { object?: { statusCheckRollup?: { contexts?: { nodes?: unknown } } | null } | null } | null } }

/** The checks GitHub ran on origin's copy of the pushed commit, or null when it has none. Throws when gh fails. */
function fetchCommitChecks(cwd: string, deps: GitReviewCacheDeps): GitCiChecks | null {
    const url = getOriginUrl(cwd, deps);
    const remote = url ? parseRemoteUrl(url) : null;
    const commit = getPushedCommit(cwd, deps);
    if (!url || !remote || !commit) {
        return null;
    }

    const output = deps.execFileSync(
        resolveExecutable('gh'),
        [
            'api', 'graphql',
            '--hostname', getEffectiveRemoteHost(url, remote.host, deps),
            '-f', `query=${COMMIT_CHECKS_QUERY}`,
            '-f', `owner=${remote.owner}`,
            '-f', `name=${remote.repo}`,
            '-f', `oid=${commit}`
        ],
        {
            encoding: 'utf8',
            stdio: ['pipe', 'pipe', 'pipe'],
            cwd,
            env: withGitHardeningEnv(process.env),
            timeout: CLI_TIMEOUT,
            windowsHide: true
        }
    );
    const response = JSON.parse(output) as CommitChecksResponse;
    return computeCiRollup(response.data?.repository?.object?.statusCheckRollup?.contexts?.nodes);
}

// An open pull request's checks are the branch's; once it is merged or closed,
// or without one, the pushed commit's are
function usesPullRequestChecks(data: GitReviewData | null): boolean {
    return data?.state === 'OPEN';
}

function hasQueriedChecks(cached: CachedGitReviewData): boolean {
    return cached.checksQueried && (usesPullRequestChecks(cached.data) || cached.commitChecks !== undefined);
}

export function fetchGitReviewData(
    cwd: string,
    givenDeps: GitReviewCacheDeps = DEFAULT_GIT_REVIEW_CACHE_DEPS,
    options: GitReviewFetchOptions = {}
): GitReviewData | null {
    const deps: GitReviewCacheDeps = { ...givenDeps, gitAnswers: new Map() };
    const includeChecks = options.includeChecks ?? false;
    const cachePath = getCachePath(cwd, getCacheRef(cwd, deps), deps);
    const cached = readCache(cachePath, deps);
    if (cached !== 'miss'
        && !cached.stale
        && (!includeChecks || hasQueriedChecks(cached))) {
        return cached.data;
    }
    const repoRef = getOriginRepoRef(cwd, deps);
    const deadline = deps.now() + CLI_TIMEOUT;

    const providers = getProviderCandidates(cwd, deps);
    let ghAvailable = false;

    // Undefined when the checks weren't asked for or the pull request's count
    const lookUpCommitChecks = (data: GitReviewData | null): GitCiChecks | null | undefined => {
        if (!includeChecks || usesPullRequestChecks(data)) {
            return undefined;
        }
        try {
            return ghAvailable ? fetchCommitChecks(cwd, deps) : null;
        } catch {
            // Keep the last ones through a failed lookup
            return cached === 'miss' ? null : cached.commitChecks ?? null;
        }
    };

    for (const provider of providers) {
        if (!isCliAvailable(provider, deadline, deps)) {
            continue;
        }
        ghAvailable ||= provider === 'gh';
        try {
            const data = fetchFromProvider(provider, cwd, repoRef, includeChecks, deadline, deps);
            if (data) {
                writeCache(cachePath, data, includeChecks, deps, lookUpCommitChecks(data));
                return data;
            }
        } catch { /* try next provider */ }
    }

    // Keep useful stale data on transient refresh failures. Its mtime stays
    // stale, so renders keep asking for a refresh: the recorded failure backs
    // those off, rather than each spawning one as the last one's lock expires.
    if (cached !== 'miss' && cached.data !== null) {
        recordRefreshFailure(cachePath, deps);
        return cached.data;
    }

    writeCache(cachePath, null, true, deps, lookUpCommitChecks(null));
    return null;
}

function getRefreshLockPath(cachePath: string): string {
    return `${cachePath}.lock`;
}

function releaseRefreshLock(lockPath: string, deps: GitReviewCacheDeps): void {
    try {
        deps.unlinkSync(lockPath);
    } catch {
        // Another process may already have cleaned up a stale lock.
    }
}

function createRefreshLock(cachePath: string, deps: GitReviewCacheDeps): string | null {
    const cacheDir = getGitReviewCacheDir(deps);
    try {
        if (!deps.existsSync(cacheDir)) {
            deps.mkdirSync(cacheDir, { recursive: true });
        }
    } catch {
        return null;
    }

    const lockPath = getRefreshLockPath(cachePath);
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const descriptor = deps.openSync(lockPath, 'wx');
            deps.closeSync(descriptor);
            return lockPath;
        } catch {
            try {
                const age = deps.now() - deps.statSync(lockPath).mtimeMs;
                if (age <= REFRESH_LOCK_STALE_MS) {
                    return null;
                }
                deps.unlinkSync(lockPath);
            } catch {
                return null;
            }
        }
    }
    return null;
}

function scheduleRefresh(
    cwd: string,
    cachePath: string,
    includeChecks: boolean,
    deps: GitReviewCacheDeps
): void {
    const scriptPath = deps.getScriptPath();
    if (!scriptPath) {
        return;
    }

    if (isRefreshBackedOff(cachePath, deps)) {
        return;
    }

    const lockPath = createRefreshLock(cachePath, deps);
    if (!lockPath) {
        return;
    }

    try {
        const child = deps.spawn(
            deps.getExecPath(),
            [
                scriptPath,
                GIT_REVIEW_REFRESH_FLAG,
                cwd,
                includeChecks ? 'checks' : 'metadata',
                lockPath
            ],
            {
                detached: true,
                stdio: 'ignore',
                windowsHide: true
            }
        );
        child.unref();
    } catch {
        releaseRefreshLock(lockPath, deps);
    }
}

function getCachedEntry(
    cwd: string,
    options: GitReviewCachedOptions,
    deps: GitReviewCacheDeps
): CachedGitReviewData | null {
    const includeChecks = options.includeChecks ?? false;
    const ref = options.context
        ? getCacheRefFromContext(options.context, cwd, deps)
        : getCacheRef(cwd, deps);
    const cachePath = getCachePath(cwd, ref, deps);
    const cached = readCache(cachePath, deps);
    const needsRefresh = cached === 'miss'
        || cached.stale
        || (includeChecks && !hasQueriedChecks(cached));

    if (needsRefresh) {
        scheduleRefresh(cwd, cachePath, includeChecks, deps);
    }

    return cached === 'miss' ? null : cached;
}

export function getCachedGitReviewData(
    cwd: string,
    options: GitReviewCachedOptions = {},
    deps: GitReviewCacheDeps = DEFAULT_GIT_REVIEW_CACHE_DEPS
): GitReviewData | null {
    return getCachedEntry(cwd, options, deps)?.data ?? null;
}

/** The branch's CI checks: its open pull request's, else its newest pushed commit's. */
export function getCachedGitCiChecks(
    cwd: string,
    options: Omit<GitReviewCachedOptions, 'includeChecks'> = {},
    deps: GitReviewCacheDeps = DEFAULT_GIT_REVIEW_CACHE_DEPS
): GitCiChecks | null {
    const entry = getCachedEntry(cwd, { ...options, includeChecks: true }, deps);
    const pullRequestChecks = entry?.data?.checks ?? null;
    return usesPullRequestChecks(entry?.data ?? null)
        ? pullRequestChecks
        : entry?.commitChecks ?? pullRequestChecks;
}

export function refreshGitReviewCacheFromCli(
    cwd: string,
    options: GitReviewFetchOptions,
    lockPath: string,
    deps: GitReviewCacheDeps = DEFAULT_GIT_REVIEW_CACHE_DEPS
): void {
    const expectedLockPath = getRefreshLockPath(
        getCachePath(cwd, getCacheRef(cwd, deps), deps)
    );
    try {
        fetchGitReviewData(cwd, deps, options);
    } finally {
        // Only unlink the path derived from the supplied repository. This
        // keeps the internal CLI mode from becoming an arbitrary file delete.
        if (lockPath === expectedLockPath) {
            releaseRefreshLock(lockPath, deps);
        }
    }
}

export function getGitReviewStatusLabel(state: string, reviewDecision: string): string {
    if (state === 'MERGED')
        return 'MERGED';
    if (state === 'CLOSED')
        return 'CLOSED';
    if (reviewDecision === 'APPROVED')
        return 'APPROVED';
    if (reviewDecision === 'CHANGES_REQUESTED')
        return 'CHANGES_REQ';
    if (state === 'OPEN')
        return 'OPEN';
    return state;
}

export function truncateTitle(title: string, maxWidth?: number): string {
    const limit = maxWidth ?? DEFAULT_TITLE_MAX_WIDTH;
    if (getVisibleWidth(title) <= limit)
        return title;
    // Cut by terminal columns and whole characters, so wide (CJK) characters
    // count twice and an emoji is never split in half
    return `${truncateStyledText(title, limit - 1, { ellipsis: false })}…`;
}
