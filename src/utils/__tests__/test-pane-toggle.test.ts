import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it
} from 'vitest';

import { toggleTestPane } from '../test-pane-toggle';
import type {
    LayoutRunner,
    TmuxRunner
} from '../test-progress';
import { runTestViewCommand } from '../test-view';

interface FakePane {
    id: string;
    command?: string;
    directory?: string;
    testLayout?: string;
    owner?: string;
    mode?: string;
    hidden?: string;
}

// A window's panes; set-option changes a pane's hidden layout, and the layout
// runner closes or opens the owner's test pane as test-progress does
function fakeWindow(panes: FakePane[], status = 0) {
    const asked: string[][] = [];
    const tmux: TmuxRunner = (args) => {
        if (args[0] === 'list-panes') {
            // runTmux trims its output, so the last row loses its empty fields
            return panes.map(pane => [pane.id, pane.command ?? 'zsh', pane.directory ?? '/nowhere', pane.testLayout ?? '', pane.owner ?? '', pane.mode ?? '', pane.hidden ?? ''].join('\t')).join('\n').trim();
        }
        if (args[0] === 'set-option') {
            const pane = panes.find(candidate => candidate.id === args[3]);
            if (pane) {
                pane.hidden = args[4] === '-u' ? '' : args[5];
            }
            return '';
        }
        return null;
    };
    const layout: LayoutRunner = (args) => {
        asked.push(args);
        if (status !== 0) {
            return { status, output: 'it failed' };
        }
        const [mode = ''] = args;
        const owner = args[args.indexOf('-t') + 1];
        const ownerPane = panes.find(pane => pane.id === owner);
        if (ownerPane) {
            ownerPane.mode = mode;
        }
        const at = panes.findIndex(pane => (pane.testLayout ?? '') !== '');
        if (at !== -1) {
            panes.splice(at, 1);
        }
        if (mode !== 'off') {
            panes.push({ id: '%90', command: 'python3', testLayout: mode === 'right' ? '1' : mode, owner });
        }
        return { status: 0, output: `test-progress pane: ${mode}` };
    };
    return { tmux, layout, asked, panes };
}

const ENV = { TMUX: '/tmp/tmux/default,1,0', TEST_PROGRESS_DIR: '/nowhere' };

describe('toggleTestPane', () => {
    it('closes an open pane, then opens it again in the same layout', () => {
        const { tmux, layout, asked, panes } = fakeWindow([
            { id: '%1', command: 'claude' },
            { id: '%9', testLayout: 'bottom', owner: '%1' }
        ]);

        expect(toggleTestPane('%1', ENV, tmux, layout)).toEqual({ ok: true, message: 'test-progress pane: off' });
        expect(panes).toEqual([{ id: '%1', command: 'claude', mode: 'off', hidden: 'bottom' }]);
        expect(toggleTestPane('%1', ENV, tmux, layout)).toEqual({ ok: true, message: 'test-progress pane: bottom' });
        expect(panes[0]?.hidden).toBe('');
        expect(asked).toEqual([['off', '-t', '%1'], ['bottom', '-t', '%1']]);
    });

    it('takes the default pane as the right one', () => {
        const { tmux, layout, panes } = fakeWindow([{ id: '%1', command: 'claude' }, { id: '%9', testLayout: '1', owner: '%1' }]);

        toggleTestPane('%1', ENV, tmux, layout);
        expect(panes[0]?.hidden).toBe('right');
    });

    it('works from the test pane itself and from another pane of the window', () => {
        for (const pressed of ['%9', '%2']) {
            const { tmux, layout, asked } = fakeWindow([
                { id: '%2' },
                { id: '%1', command: 'claude' },
                { id: '%9', testLayout: '1', owner: '%1' }
            ]);

            toggleTestPane(pressed, ENV, tmux, layout);
            // %9 is gone by now, so the second press comes from a pane that is left
            toggleTestPane('%2', ENV, tmux, layout);
            expect(asked).toEqual([['off', '-t', '%1'], ['right', '-t', '%1']]);
        }
    });

    it('gives a pane without an owner to the window\'s Claude pane', () => {
        const { tmux, layout, asked } = fakeWindow([{ id: '%2' }, { id: '%1', command: '2.1.300' }, { id: '%9', testLayout: '1' }]);

        toggleTestPane('%9', ENV, tmux, layout);
        expect(asked).toEqual([['off', '-t', '%1']]);
    });

    it('prefers the pressed pane\'s own test pane', () => {
        const { tmux, layout, asked } = fakeWindow([
            { id: '%1', command: 'claude' },
            { id: '%2', command: 'claude' },
            { id: '%8', testLayout: '1', owner: '%1' },
            { id: '%9', testLayout: 'compact-bottom', owner: '%2' }
        ]);

        toggleTestPane('%2', ENV, tmux, layout);
        expect(asked).toEqual([['off', '-t', '%2']]);
    });

    it.each([
        ['compact-bottom', 'compact-bottom'],
        ['off', 'right'],
        ['notify', 'right'],
        ['', 'right']
    ])('with nothing hidden and the mode %j, opens %s', (mode, opened) => {
        const { tmux, layout, asked } = fakeWindow([{ id: '%1', command: 'claude', mode }]);

        toggleTestPane('%1', ENV, tmux, layout);
        expect(asked).toEqual([[opened, '-t', '%1']]);
    });

    it('opens the layout picked while hidden', () => {
        const { tmux, layout, asked } = fakeWindow([{ id: '%1', command: 'claude', mode: 'compact-bottom', hidden: 'side' }]);

        toggleTestPane('%1', ENV, tmux, layout);
        expect(asked).toEqual([['compact-bottom', '-t', '%1']]);
    });

    it('leaves the state alone when test-progress fails or is missing', () => {
        const failing = fakeWindow([{ id: '%1' }, { id: '%9', testLayout: '1', owner: '%1' }], 2);
        expect(toggleTestPane('%1', ENV, failing.tmux, failing.layout)).toEqual({ ok: false, message: 'it failed' });
        expect(failing.panes[0]?.hidden).toBeUndefined();

        const missing = toggleTestPane('%1', ENV, failing.tmux, () => null);
        expect(missing.ok).toBe(false);
        expect(missing.message).toContain('not installed');
    });

    it('fails for a pane tmux does not have', () => {
        expect(toggleTestPane('%7', ENV, fakeWindow([{ id: '%1' }]).tmux, () => null).message).toBe('tmux has no pane %7.');
        expect(toggleTestPane('%7', ENV, () => null, () => null).ok).toBe(false);
    });

    describe('with a run kept', () => {
        let dir: string;

        beforeEach(() => {
            dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ccsl-toggle-')));
            fs.mkdirSync(path.join(dir, 'app', '.git'), { recursive: true });
            fs.mkdirSync(path.join(dir, 'app', 'src'));
            const run = path.join(dir, 'state', 'app', 'run-1');
            fs.mkdirSync(run, { recursive: true });
            fs.writeFileSync(path.join(run, 'events.jsonl'), `${JSON.stringify({ t: 'start', root: path.join(dir, 'app') })}\n`);
            fs.symlinkSync('run-1', path.join(dir, 'state', 'app', 'latest'));
        });

        afterEach(() => {
            fs.rmSync(dir, { recursive: true, force: true });
        });

        it('shows the project\'s latest run, from any directory of it', () => {
            const { tmux, layout, asked } = fakeWindow([{ id: '%1', command: 'claude', directory: path.join(dir, 'app', 'src') }]);

            toggleTestPane('%1', { ...ENV, TEST_PROGRESS_DIR: path.join(dir, 'state') }, tmux, layout);
            expect(asked).toEqual([['right', '--run', path.join(dir, 'state', 'app', 'latest'), '-t', '%1']]);
        });

        it('leaves out a run of another project with the same name', () => {
            fs.mkdirSync(path.join(dir, 'other', 'app', '.git'), { recursive: true });
            const { tmux, layout, asked } = fakeWindow([{ id: '%1', directory: path.join(dir, 'other', 'app') }]);

            toggleTestPane('%1', { ...ENV, TEST_PROGRESS_DIR: path.join(dir, 'state') }, tmux, layout);
            expect(asked).toEqual([['right', '-t', '%1']]);
        });
    });
});

describe('runTestViewCommand toggle', () => {
    it('toggles this pane, or the one -t names', () => {
        const { tmux, layout, asked } = fakeWindow([{ id: '%1', mode: 'compact-bottom' }, { id: '%2', mode: 'bottom' }]);

        expect(runTestViewCommand(['toggle', '-t', '%2'], ENV, tmux, layout).ok).toBe(true);
        expect(asked).toEqual([['bottom', '-t', '%2']]);
        toggleTestPane('%2', ENV, tmux, layout);
        runTestViewCommand(['toggle'], { ...ENV, TMUX_PANE: '%1' }, tmux, layout);
        expect(asked[2]?.slice(-2)).toEqual(['-t', '%2']);
    });

    it.each([
        [['toggle', '--global']],
        [['toggle', '-t']],
        [['toggle', '-t', 'main:1']],
        [['toggle', 'side']]
    ])('rejects %j', (args) => {
        const result = runTestViewCommand(args, { ...ENV, TMUX_PANE: '%1' }, () => null, () => null);
        expect(result.ok).toBe(false);
        expect(result.message).toContain('Usage:');
    });

    it('fails outside tmux', () => {
        expect(runTestViewCommand(['toggle'], {}, () => null, () => null).message).toContain('Not running inside tmux');
    });
});
