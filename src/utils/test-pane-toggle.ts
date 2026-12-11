import * as fs from 'node:fs';
import * as path from 'node:path';

import {
    TEST_PROGRESS_MODE_OPTION,
    getTestProgressProject,
    getTestProgressStateDir,
    isClaudeCommand,
    parseTestProgressMode,
    readLatestTestRun,
    runLayout,
    runTmux,
    type LayoutRunner,
    type SetModeResult,
    type TmuxRunner
} from './test-progress';

// `ccstatusline --test-view toggle`: closes the test pane beside a pane, or
// opens it again, meant for a tmux key. test-progress marks the pane it opens
// with @test_progress (the layout; 1 for the default) and @test_progress_owner
// (the pane it belongs to). While the pane is hidden, its owner keeps the
// layout to come back to in this option.
export const HIDDEN_LAYOUT_OPTION = '@ccstatusline_test_pane';

// The layouts that have a pane; off and notify don't
const PANE_LAYOUTS: readonly string[] = ['right', 'bottom', 'left', 'top', 'compact-bottom', 'compact-top', 'verbose'];
const DEFAULT_LAYOUT = 'right';

const PANE_FORMAT = [
    '#{pane_id}',
    '#{pane_current_command}',
    '#{pane_current_path}',
    '#{@test_progress}',
    '#{@test_progress_owner}',
    `#{${TEST_PROGRESS_MODE_OPTION}}`,
    `#{${HIDDEN_LAYOUT_OPTION}}`
].join('\t');

interface Pane {
    id: string;
    command: string;
    directory: string;
    // The layout of a test pane, '' for any other pane
    testLayout: string;
    owner: string;
    mode: string;
    hiddenLayout: string;
}

function listWindowPanes(target: string, tmux: TmuxRunner): Pane[] | null {
    const listing = tmux(['list-panes', '-t', target, '-F', PANE_FORMAT]);
    return listing === null ? null : listing.split('\n').filter(line => line !== '').map((line) => {
        const [id = '', command = '', directory = '', testLayout = '', owner = '', mode = '', hiddenLayout = ''] = line.split('\t');
        return { id, command, directory, testLayout, owner, mode, hiddenLayout };
    });
}

// The pane layout a word names, or null
function paneLayout(value: string): string | null {
    const mode = parseTestProgressMode(value);
    return mode !== null && PANE_LAYOUTS.includes(mode) ? mode : null;
}

function layoutName(value: string): string {
    return paneLayout(value) ?? DEFAULT_LAYOUT;
}

// The pane whose hidden test pane to show: the one the key was pressed in if
// it has one, else one in its window that has, else the window's only Claude
// Code pane, else the one the key was pressed in
function findOwner(panes: Pane[], target: Pane): Pane {
    if (target.hiddenLayout !== '' || isClaudeCommand(target.command)) {
        return target;
    }
    const hidden = panes.find(pane => pane.hiddenLayout !== '');
    const claudes = panes.filter(pane => isClaudeCommand(pane.command));
    return hidden ?? (claudes.length === 1 ? claudes[0] : undefined) ?? target;
}

// The run test-progress last kept for the project a directory is in
function findLatestRun(directory: string, env: NodeJS.ProcessEnv): string | null {
    let root = directory;
    while (!fs.existsSync(path.join(root, '.git'))) {
        const parent = path.dirname(root);
        if (parent === root) {
            root = directory;
            break;
        }
        root = parent;
    }
    // Another project of the same name may have the directory
    if (readLatestTestRun(root, { env }) === null) {
        return null;
    }
    return path.join(getTestProgressStateDir(env), getTestProgressProject(root), 'latest');
}

export function toggleTestPane(
    target: string,
    env: NodeJS.ProcessEnv = process.env,
    tmux: TmuxRunner = runTmux,
    layout: LayoutRunner = runLayout
): SetModeResult {
    const panes = listWindowPanes(target, tmux);
    const pressed = panes?.find(pane => pane.id === target);
    if (!panes || !pressed) {
        return { ok: false, message: `tmux has no pane ${target}.` };
    }

    const open = pressed.testLayout !== ''
        ? pressed
        : panes.find(pane => pane.testLayout !== '' && pane.owner === target)
            ?? panes.find(pane => pane.testLayout !== '');

    const runLayoutFor = (owner: string, args: string[]): SetModeResult => {
        const result = layout([...args, '-t', owner], env);
        if (result === null) {
            return { ok: false, message: 'test-progress is not installed, so there is no test pane to toggle.' };
        }
        return { ok: result.status === 0, message: result.output || `test-progress layout exited ${result.status}.` };
    };

    if (open) {
        // A pane from before test-progress kept owners belongs to any pane
        const owner = panes.find(pane => pane.id === open.owner)
            ?? findOwner(panes.filter(pane => pane !== open), pressed === open ? panes.find(pane => pane !== open) ?? pressed : pressed);
        const result = runLayoutFor(owner.id, ['off']);
        if (result.ok) {
            tmux(['set-option', '-p', '-t', owner.id, HIDDEN_LAYOUT_OPTION, layoutName(open.testLayout)]);
        }
        return result;
    }

    const owner = findOwner(panes, pressed);
    // Hiding set the mode to off: any other is a layout picked since
    const run = findLatestRun(owner.directory, env);
    const result = runLayoutFor(owner.id, [paneLayout(owner.mode) ?? layoutName(owner.hiddenLayout), ...(run === null ? [] : ['--run', run])]);
    if (result.ok) {
        tmux(['set-option', '-p', '-t', owner.id, '-u', HIDDEN_LAYOUT_OPTION]);
    }
    return result;
}
