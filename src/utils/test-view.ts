import { toggleTestPane } from './test-pane-toggle';
import {
    TEST_PROGRESS_MODES,
    describeTestProgressMode,
    parseTestProgressMode,
    resolveTestProgressMode,
    runLayout,
    runTmux,
    setTestProgressMode,
    tmuxPane,
    type LayoutRunner,
    type SetModeResult,
    type TestProgressMode,
    type TmuxRunner
} from './test-progress';

export const TEST_VIEW_FLAG = '--test-view';
const GLOBAL_FLAG = '--global';
const TARGET_FLAG = '-t';
const TEST_VIEW_USAGE = `Usage: ccstatusline ${TEST_VIEW_FLAG} [${TEST_PROGRESS_MODES.join('|')}|next] [${GLOBAL_FLAG}] [${TARGET_FLAG} PANE]\n       ccstatusline ${TEST_VIEW_FLAG} toggle [${TARGET_FLAG} PANE]`;

// What `--test-view next` steps through, as `test-progress layout next` does
const TEST_PROGRESS_CYCLE: readonly TestProgressMode[] = ['right', 'bottom', 'left', 'top', 'compact-bottom', 'compact-top', 'notify', 'off'];

function nextMode(env: NodeJS.ProcessEnv, tmux: TmuxRunner): TestProgressMode {
    const now = resolveTestProgressMode(env, tmux);
    const current = now === 'default' || now === null ? 'right' : now;
    const at = TEST_PROGRESS_CYCLE.indexOf(current);
    return TEST_PROGRESS_CYCLE[(at + 1) % TEST_PROGRESS_CYCLE.length] ?? 'right';
}

/**
 * `ccstatusline --test-view [MODE|next] [--global]`: without a mode, says which
 * mode this pane uses; with one, sets it for this pane, or as the global default.
 * When test-progress is installed, setting goes through `test-progress layout`,
 * which also lays an open test pane out again at once; otherwise the tmux option
 * is set here. `toggle` closes or reopens the test pane (see test-pane-toggle.ts).
 * -t names another tmux pane than this one. ARGS are the words after the flag.
 */
export function runTestViewCommand(
    args: string[],
    env: NodeJS.ProcessEnv = process.env,
    tmux: TmuxRunner = runTmux,
    layout: LayoutRunner = runLayout
): SetModeResult {
    const targetAt = args.indexOf(TARGET_FLAG);
    if (targetAt !== -1) {
        const target = args[targetAt + 1] ?? '';
        return /^%\d+$/.test(target)
            ? runTestViewCommand(args.toSpliced(targetAt, 2), { ...env, TMUX_PANE: target }, tmux, layout)
            : { ok: false, message: TEST_VIEW_USAGE };
    }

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

    if (mode === 'toggle') {
        const toggled = tmuxPane(env);
        if (global) {
            return { ok: false, message: TEST_VIEW_USAGE };
        }
        return toggled
            ? toggleTestPane(toggled, env, tmux, layout)
            : { ok: false, message: 'Not running inside tmux: test-progress only opens its pane in tmux.' };
    }

    const named = parseTestProgressMode(mode);
    if (named === null && mode !== 'next') {
        return { ok: false, message: `Unknown mode "${mode}". ${TEST_VIEW_USAGE}` };
    }

    const pane = tmuxPane(env);
    if (pane) {
        const delegated = layout([named ?? mode, ...(global ? [GLOBAL_FLAG] : []), '-t', pane], env);
        if (delegated !== null) {
            return { ok: delegated.status === 0, message: delegated.output || `test-progress layout exited ${delegated.status}.` };
        }
    }

    const chosen = named ?? nextMode(env, tmux);
    return setTestProgressMode(chosen, global ? 'global' : 'pane', env, tmux);
}
