import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { resolveExecutable } from './executable-path';

// test-progress (~/.shell) runs a project's tests and shows them in a tmux pane
// beside the pane that started them. Its pane layout comes, first match wins,
// from TEST_PROGRESS_PANE in its environment, then the @test_progress_pane tmux
// option as tmux resolves it for that pane (pane, window, session, global).
// Each run is kept as one JSON record per line in
// <state dir>/<project>/<run id>/events.jsonl, with <project>/latest linking
// the newest run.

// side is the default pane by name (the live view beside); bottom the live view
// below at half the height; compact 4 rows below; verbose half the width beside;
// notify no pane, a notifyd notification follows the run
export const TEST_PROGRESS_MODES = ['off', 'side', 'bottom', 'compact', 'verbose', 'notify', 'default'] as const;
export type TestProgressMode = typeof TEST_PROGRESS_MODES[number];

// What `--test-view next` steps through, as `test-progress layout next` does
const TEST_PROGRESS_CYCLE: readonly TestProgressMode[] = ['side', 'bottom', 'compact', 'notify', 'off'];

export const TEST_PROGRESS_MODE_OPTION = '@test_progress_pane';

export function isTestProgressMode(value: string): value is TestProgressMode {
    return (TEST_PROGRESS_MODES as readonly string[]).includes(value);
}

export type TmuxRunner = (args: string[]) => string | null;

export const runTmux: TmuxRunner = (args) => {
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

const NAMED_MODES = ['off', 'bottom', 'compact', 'verbose', 'notify'];

function modeFromEnvironment(value: string | undefined): TestProgressMode | null {
    if (value === '0' || value === 'off') {
        return 'off';
    }
    if (value === 'side') {
        return 'default';
    }
    return value && NAMED_MODES.includes(value) ? value as TestProgressMode : null;
}

// What test-progress makes of the option: off, bottom, compact and verbose as
// given, anything else (unset, empty, side, unknown) its default side pane
function modeFromOption(value: string): TestProgressMode {
    return NAMED_MODES.includes(value) ? value as TestProgressMode : 'default';
}

function tmuxPane(env: NodeJS.ProcessEnv): string | null {
    return env.TMUX && env.TMUX_PANE ? env.TMUX_PANE : null;
}

// A pane runs Claude Code when its command is claude, or a native install's
// binary, which is named by its version
function isClaudeCommand(command: string): boolean {
    return command === 'claude' || /^\d+\.\d+\.\d+$/.test(command);
}

function realPath(dir: string): string {
    try {
        return fs.realpathSync(dir);
    } catch {
        return dir;
    }
}

/** The session's tmux pane, or why it can't be told: no pane, or this many that could be it. */
export type SessionPane = { pane: string } | { unresolved: 'none' } | { unresolved: 'ambiguous'; count: number };

/**
 * The tmux pane of the Claude Code session in these directories. Claude Code's
 * daemon runs a session (and so the status line) away from the pane its client
 * runs in, without TMUX or TMUX_PANE; then the pane is the one running claude
 * whose directory is the session's. Null when no tmux server answers.
 */
export function findSessionPane(env: NodeJS.ProcessEnv, tmux: TmuxRunner, sessionDirs: string[]): SessionPane | null {
    const pane = tmuxPane(env);
    if (pane) {
        return { pane };
    }
    const listing = tmux(['list-panes', '-a', '-F', '#{pane_id}\t#{pane_current_command}\t#{pane_current_path}']);
    if (listing === null) {
        return null;
    }
    const dirs = new Set(sessionDirs.filter(dir => dir !== '').map(realPath));
    const matches = listing.split('\n')
        .map(line => line.split('\t'))
        .filter(([id, command, dir]) => id && command && dir && isClaudeCommand(command) && dirs.has(dir))
        .flatMap(([id]) => (id ? [id] : []));
    if (matches.length === 1 && matches[0]) {
        return { pane: matches[0] };
    }
    return matches.length === 0 ? { unresolved: 'none' } : { unresolved: 'ambiguous', count: matches.length };
}

/** What the layout part shows when the pane can't be told: (none) or (2 sessions). */
export function describeUnresolvedPane(pane: Exclude<SessionPane, { pane: string }>): string {
    return pane.unresolved === 'none' ? '(none)' : `(${pane.count} sessions)`;
}

/** The mode for a known pane: TEST_PROGRESS_PANE, else the pane's tmux option; null when tmux can't be asked. */
export function resolvePaneMode(pane: string, env: NodeJS.ProcessEnv, tmux: TmuxRunner): TestProgressMode | null {
    const fromEnvironment = modeFromEnvironment(env.TEST_PROGRESS_PANE);
    if (fromEnvironment) {
        return fromEnvironment;
    }
    const value = tmux(['display-message', '-p', '-t', pane, `#{${TEST_PROGRESS_MODE_OPTION}}`]);
    return value === null ? null : modeFromOption(value);
}

/**
 * The pane mode a test run started from this environment would use, or null
 * outside tmux (where test-progress opens no pane) and when tmux can't be asked.
 */
export function resolveTestProgressMode(env: NodeJS.ProcessEnv = process.env, tmux: TmuxRunner = runTmux): TestProgressMode | null {
    const pane = tmuxPane(env);
    if (!pane) {
        return null;
    }

    const fromEnvironment = modeFromEnvironment(env.TEST_PROGRESS_PANE);
    if (fromEnvironment) {
        return fromEnvironment;
    }

    const value = tmux(['display-message', '-p', '-t', pane, `#{${TEST_PROGRESS_MODE_OPTION}}`]);
    return value === null ? null : modeFromOption(value);
}

export type TestProgressScope = 'pane' | 'global';

export interface SetModeResult {
    ok: boolean;
    message: string;
}

/**
 * Sets the mode for this tmux pane, or the global default. 'default' removes
 * the setting, so a pane falls back to the global value and the global value
 * to test-progress's default.
 */
export function setTestProgressMode(
    mode: TestProgressMode,
    scope: TestProgressScope,
    env: NodeJS.ProcessEnv = process.env,
    tmux: TmuxRunner = runTmux
): SetModeResult {
    const pane = tmuxPane(env);
    if (!pane) {
        return { ok: false, message: 'Not running inside tmux: test-progress only opens its pane in tmux.' };
    }

    const target = scope === 'global' ? ['-g'] : ['-p', '-t', pane];
    const args = mode === 'default'
        ? ['set-option', ...target, '-u', TEST_PROGRESS_MODE_OPTION]
        : ['set-option', ...target, TEST_PROGRESS_MODE_OPTION, mode];
    if (tmux(args) === null) {
        return { ok: false, message: `tmux could not set ${TEST_PROGRESS_MODE_OPTION}.` };
    }

    const resolved = resolveTestProgressMode(env, tmux);
    const effective = resolved === null ? mode : modeName(resolved);
    const where = scope === 'global' ? 'the global default' : `pane ${pane}`;
    const change = mode === 'default' ? `cleared for ${where}` : `${mode} for ${where}`;
    return { ok: true, message: `Test pane: ${change}; this pane now uses ${effective}.${overrideNote(env)}` };
}

export function describeTestProgressMode(env: NodeJS.ProcessEnv = process.env, tmux: TmuxRunner = runTmux): SetModeResult {
    const pane = tmuxPane(env);
    if (!pane) {
        return { ok: false, message: 'Not running inside tmux: test-progress only opens its pane in tmux.' };
    }

    const mode = resolveTestProgressMode(env, tmux);
    if (mode === null) {
        return { ok: false, message: 'tmux could not be asked for the test pane mode.' };
    }

    const paneValue = tmux(['show-options', '-p', '-q', '-v', '-t', pane, TEST_PROGRESS_MODE_OPTION]);
    const source = paneValue ? 'set on this pane' : 'inherited';
    return { ok: true, message: `Test pane: ${modeName(mode)} (${source}).${overrideNote(env)}` };
}

function overrideNote(env: NodeJS.ProcessEnv): string {
    return modeFromEnvironment(env.TEST_PROGRESS_PANE)
        ? ` TEST_PROGRESS_PANE=${env.TEST_PROGRESS_PANE} in this environment overrides the option.`
        : '';
}

export function getTestProgressStateDir(env: NodeJS.ProcessEnv = process.env): string {
    if (env.TEST_PROGRESS_DIR) {
        return env.TEST_PROGRESS_DIR;
    }
    return path.join(env.XDG_STATE_HOME ?? path.join(os.homedir(), '.local', 'state'), 'test-progress');
}

// test-progress names a project after the last part of its root, without
// leading dots: ~/.shell is "shell"
export function getTestProgressProject(root: string): string {
    return path.basename(root).replace(/^\.+/, '') || 'project';
}

export type TestRunState = 'running' | 'passed' | 'failed' | 'aborted';

export interface TestRunSummary {
    state: TestRunState;
    done: number;
    passed: number;
    failed: number;
    skipped: number;
    // The planned test count, when the runner gave one; estimated when it is
    // the previous run's count
    total: number | null;
    totalEstimated: boolean;
    // Whether the runner reported tests one by one. A generic runner only has
    // its exit status.
    counted: boolean;
    exitStatus: number | null;
    // When a finished or aborted run ended, in epoch ms: its end record's time,
    // else (killed) when its events were last written; null while it runs
    endedAt: number | null;
}

type JsonRecord = Record<string, unknown>;

function parseRecord(line: string): JsonRecord | null {
    try {
        const value: unknown = JSON.parse(line);
        return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as JsonRecord : null;
    } catch {
        // A run being written can end in a partial line
        return null;
    }
}

function numberField(record: JsonRecord, key: string): number | null {
    const value = record[key];
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

// Result records outnumber the rest by far, so they are matched rather than
// parsed: only their status is needed
const RESULT_RECORD = /^\{\s*"t"\s*:\s*"result"/;
const RESULT_STATUS = /"status"\s*:\s*"(pass|fail|skip)"/;

function isProcessAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'EPERM';
    }
}

export interface ReadRunOptions {
    env?: NodeJS.ProcessEnv;
    hostname?: string;
    isAlive?: (pid: number) => boolean;
}

function samePath(a: string, b: string): boolean {
    const resolve = (value: string) => {
        try {
            return fs.realpathSync(value);
        } catch {
            return path.resolve(value);
        }
    };
    return resolve(a) === resolve(b);
}

/**
 * The newest test-progress run of the project rooted at ROOT, or null when
 * there is none (or the newest run belongs to another root of the same name).
 */
export function readLatestTestRun(root: string, options: ReadRunOptions = {}): TestRunSummary | null {
    const eventsPath = path.join(
        getTestProgressStateDir(options.env),
        getTestProgressProject(root),
        'latest',
        'events.jsonl'
    );

    let content: string;
    let modifiedAt: number;
    try {
        content = fs.readFileSync(eventsPath, 'utf8');
        modifiedAt = fs.statSync(eventsPath).mtimeMs;
    } catch {
        return null;
    }

    let start: JsonRecord | null = null;
    let end: JsonRecord | null = null;
    let total: number | null = null;
    let totalEstimated = false;
    let passed = 0;
    let failed = 0;
    let skipped = 0;

    for (const line of content.split('\n')) {
        if (line.length === 0) {
            continue;
        }

        if (RESULT_RECORD.test(line)) {
            const status = RESULT_STATUS.exec(line)?.[1];
            if (status === 'pass') {
                passed++;
            } else if (status === 'fail') {
                failed++;
            } else if (status === 'skip') {
                skipped++;
            }
            continue;
        }

        const record = parseRecord(line);
        if (!record) {
            continue;
        }

        if (record.t === 'start') {
            start = record;
        } else if (record.t === 'plan') {
            // Plans can come late and grow; a guessed one says est
            const planned = numberField(record, 'total');
            if (planned !== null && planned >= (total ?? 0)) {
                total = planned;
                totalEstimated = record.est === true;
            }
        } else if (record.t === 'end') {
            end = record;
        }
    }

    // Right after latest moves, the new run has no start record yet
    if (!start || typeof start.root !== 'string' || !samePath(start.root, root)) {
        return null;
    }

    if (end) {
        const endPassed = numberField(end, 'passed') ?? passed;
        const endFailed = numberField(end, 'failed') ?? failed;
        const endSkipped = numberField(end, 'skipped') ?? skipped;
        const exitStatus = numberField(end, 'status');
        const counted = endPassed + endFailed + endSkipped > 0;
        const aborted = end.aborted === true || exitStatus === null;
        const succeeded = counted ? endFailed === 0 && exitStatus === 0 : exitStatus === 0;
        const endTs = numberField(end, 'ts');
        return {
            state: aborted ? 'aborted' : succeeded ? 'passed' : 'failed',
            done: endPassed + endFailed + endSkipped,
            passed: endPassed,
            failed: endFailed,
            skipped: endSkipped,
            total: numberField(end, 'planned') ?? total,
            totalEstimated: false,
            counted,
            exitStatus,
            endedAt: endTs === null ? modifiedAt : endTs * 1000
        };
    }

    // No end record: live while its process runs on this host, else killed
    const pid = numberField(start, 'pid');
    const sameHost = start.host === (options.hostname ?? os.hostname());
    const alive = pid !== null && sameHost && (options.isAlive ?? isProcessAlive)(pid);
    const done = passed + failed + skipped;
    return {
        state: alive ? 'running' : 'aborted',
        done,
        passed,
        failed,
        skipped,
        total,
        totalEstimated,
        counted: done > 0,
        exitStatus: null,
        endedAt: alive ? null : modifiedAt
    };
}

export const TEST_VIEW_FLAG = '--test-view';
const GLOBAL_FLAG = '--global';
const TEST_VIEW_USAGE = `Usage: ccstatusline ${TEST_VIEW_FLAG} [${TEST_PROGRESS_MODES.join('|')}|next] [${GLOBAL_FLAG}]`;

export interface LayoutResult {
    status: number;
    output: string;
}

/** Runs `test-progress layout ARGS`; null when test-progress is not installed. */
export type LayoutRunner = (args: string[], env: NodeJS.ProcessEnv) => LayoutResult | null;

export const runLayout: LayoutRunner = (args, env) => {
    try {
        const output = execFileSync(resolveExecutable('test-progress'), ['layout', ...args], {
            encoding: 'utf8',
            timeout: 5000,
            env,
            stdio: ['ignore', 'pipe', 'pipe']
        });
        return { status: 0, output: output.trim() };
    } catch (error) {
        const failed = error as NodeJS.ErrnoException & { status?: number | null; stdout?: string; stderr?: string };
        if (failed.code === 'ENOENT' || failed.status === undefined || failed.status === null) {
            return null;
        }
        return { status: failed.status, output: `${failed.stdout ?? ''}${failed.stderr ?? ''}`.trim() };
    }
};

// The default pane by its name, as test-progress layout prints it
function modeName(mode: TestProgressMode): string {
    return mode === 'default' ? 'side' : mode;
}

function nextMode(env: NodeJS.ProcessEnv, tmux: TmuxRunner): TestProgressMode {
    const now = resolveTestProgressMode(env, tmux);
    const current = now === 'default' || now === null ? 'side' : now;
    const at = TEST_PROGRESS_CYCLE.indexOf(current);
    return TEST_PROGRESS_CYCLE[(at + 1) % TEST_PROGRESS_CYCLE.length] ?? 'side';
}

/**
 * `ccstatusline --test-view [MODE|next] [--global]`: without a mode, says which
 * mode this pane uses; with one, sets it for this pane, or as the global default.
 * When test-progress is installed, setting goes through `test-progress layout`,
 * which also lays an open test pane out again at once; otherwise the tmux option
 * is set here. ARGS are the words after the flag.
 */
export function runTestViewCommand(
    args: string[],
    env: NodeJS.ProcessEnv = process.env,
    tmux: TmuxRunner = runTmux,
    layout: LayoutRunner = runLayout
): SetModeResult {
    const global = args.includes(GLOBAL_FLAG);
    const words = args.filter(arg => arg !== GLOBAL_FLAG);
    if (words.length > 1) {
        return { ok: false, message: TEST_VIEW_USAGE };
    }

    const [mode] = words;
    if (mode === undefined) {
        return global
            ? { ok: false, message: `${GLOBAL_FLAG} needs a mode. ${TEST_VIEW_USAGE}` }
            : describeTestProgressMode(env, tmux);
    }

    if (!isTestProgressMode(mode) && mode !== 'next') {
        return { ok: false, message: `Unknown mode "${mode}". ${TEST_VIEW_USAGE}` };
    }

    const pane = tmuxPane(env);
    if (pane) {
        const delegated = layout([mode, ...(global ? [GLOBAL_FLAG] : []), '-t', pane], env);
        if (delegated !== null) {
            return { ok: delegated.status === 0, message: delegated.output || `test-progress layout exited ${delegated.status}.` };
        }
    }

    const chosen = mode === 'next' ? nextMode(env, tmux) : mode;
    return setTestProgressMode(chosen, global ? 'global' : 'pane', env, tmux);
}
