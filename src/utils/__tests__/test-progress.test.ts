import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi
} from 'vitest';

import {
    describeUnresolvedPane,
    findSessionPane,
    getTestProgressProject,
    getTestProgressStateDir,
    readLatestTestRun,
    resolveTestProgressMode,
    type LayoutRunner,
    type TmuxRunner
} from '../test-progress';
import { runTestViewCommand } from '../test-view';

const TMUX_ENV = { TMUX: '/tmp/tmux-1000/default,1,0', TMUX_PANE: '%5' };

// No test-progress installed: --test-view sets the tmux option itself
const noLayout: LayoutRunner = () => null;

// A fake tmux holding @test_progress_pane per pane and globally, resolving a
// pane's value the way tmux does: its own, else the global one
function fakeTmux(initial: { pane?: string; global?: string } = {}) {
    const state = { ...initial };
    const calls: string[][] = [];
    const tmux: TmuxRunner = (args) => {
        calls.push(args);
        const [command, ...rest] = args;
        if (command === 'display-message') {
            return state.pane ?? state.global ?? '';
        }
        if (command === 'show-options') {
            return state.pane ?? '';
        }
        if (command === 'set-option') {
            const key = rest.includes('-g') ? 'global' : 'pane';
            if (rest.includes('-u')) {
                state[key] = undefined;
            } else {
                state[key] = rest.at(-1);
            }
            return '';
        }
        return null;
    };
    return { tmux, state, calls };
}

describe('resolveTestProgressMode', () => {
    it('is null outside tmux', () => {
        expect(resolveTestProgressMode({}, fakeTmux({ global: 'compact-bottom' }).tmux)).toBeNull();
        expect(resolveTestProgressMode({ TMUX: 'x' }, fakeTmux().tmux)).toBeNull();
    });

    it.each([
        ['off', 'off'],
        ['compact', 'compact-bottom'],
        ['compact-top', 'compact-top'],
        ['header', 'compact-top'],
        ['footer', 'compact-bottom'],
        ['left', 'left'],
        ['top', 'top'],
        ['verbose', 'verbose'],
        ['bottom', 'bottom'],
        ['notify', 'off'],
        ['right', 'default'],
        ['side', 'default'],
        ['', 'default'],
        ['on', 'default'],
        ['sideways', 'default']
    ])('reads the option %j as %s', (value, mode) => {
        expect(resolveTestProgressMode(TMUX_ENV, fakeTmux({ pane: value }).tmux)).toBe(mode);
    });

    it('asks tmux for this pane, so tmux resolves window and global values', () => {
        const { tmux, calls } = fakeTmux({ global: 'verbose' });

        expect(resolveTestProgressMode(TMUX_ENV, tmux)).toBe('verbose');
        expect(calls).toEqual([['display-message', '-p', '-t', '%5', '#{@test_progress_pane}']]);
    });

    it.each([
        ['0', 'off'],
        ['off', 'off'],
        ['compact', 'compact-bottom'],
        ['verbose', 'verbose'],
        ['bottom', 'bottom'],
        ['right', 'default'],
        ['side', 'default']
    ])('lets TEST_PROGRESS_PANE=%s override the option', (value, mode) => {
        expect(resolveTestProgressMode({ ...TMUX_ENV, TEST_PROGRESS_PANE: value }, fakeTmux({ pane: 'verbose' }).tmux)).toBe(mode);
    });

    it('ignores other TEST_PROGRESS_PANE values, as test-progress does', () => {
        expect(resolveTestProgressMode({ ...TMUX_ENV, TEST_PROGRESS_PANE: '1' }, fakeTmux({ pane: 'compact-bottom' }).tmux)).toBe('compact-bottom');
    });

    it('is null when tmux fails', () => {
        expect(resolveTestProgressMode(TMUX_ENV, () => null)).toBeNull();
    });
});

describe('runTestViewCommand', () => {
    it('describes the mode and where it comes from', () => {
        expect(runTestViewCommand([], TMUX_ENV, fakeTmux({ pane: 'compact-bottom' }).tmux, noLayout))
            .toEqual({ ok: true, message: 'Test pane: compact-bottom (set on this pane).' });
        expect(runTestViewCommand([], TMUX_ENV, fakeTmux({ global: 'off' }).tmux, noLayout))
            .toEqual({ ok: true, message: 'Test pane: off (inherited).' });
    });

    it('sets the mode on this pane', () => {
        const { tmux, state, calls } = fakeTmux({ global: 'off' });

        const result = runTestViewCommand(['verbose'], TMUX_ENV, tmux, noLayout);

        expect(result).toEqual({ ok: true, message: 'Test pane: verbose for pane %5; this pane now uses verbose.' });
        expect(state).toEqual({ global: 'off', pane: 'verbose' });
        expect(calls[0]).toEqual(['set-option', '-p', '-t', '%5', '@test_progress_pane', 'verbose']);
    });

    it('sets the global default with --global, in either position', () => {
        const { tmux, state } = fakeTmux();

        expect(runTestViewCommand(['--global', 'compact-bottom'], TMUX_ENV, tmux, noLayout).ok).toBe(true);
        expect(state.global).toBe('compact-bottom');
        expect(runTestViewCommand(['--global', 'header'], TMUX_ENV, tmux, noLayout).ok).toBe(true);
        expect(state.global).toBe('compact-top');
        expect(runTestViewCommand(['off', '--global'], TMUX_ENV, tmux, noLayout).ok).toBe(true);
        expect(state.global).toBe('off');
    });

    it('clears the pane setting with default, falling back to the global one', () => {
        const { tmux, state, calls } = fakeTmux({ pane: 'compact-bottom', global: 'verbose' });

        const result = runTestViewCommand(['default'], TMUX_ENV, tmux, noLayout);

        expect(result.message).toBe('Test pane: cleared for pane %5; this pane now uses verbose.');
        expect(state.pane).toBeUndefined();
        expect(calls[0]).toEqual(['set-option', '-p', '-t', '%5', '-u', '@test_progress_pane']);
    });

    it('notes a TEST_PROGRESS_PANE override', () => {
        const result = runTestViewCommand(['verbose'], { ...TMUX_ENV, TEST_PROGRESS_PANE: '0' }, fakeTmux().tmux, noLayout);

        expect(result.message).toBe('Test pane: verbose for pane %5; this pane now uses off. TEST_PROGRESS_PANE=0 in this environment overrides the option.');
    });

    it.each([
        [['sideways'], 'Unknown mode "sideways"'],
        [['compact-bottom', 'verbose'], 'Usage:'],
        [['--global'], '--global needs a mode']
    ])('rejects %j', (args, message) => {
        const result = runTestViewCommand(args, TMUX_ENV, fakeTmux().tmux, noLayout);

        expect(result.ok).toBe(false);
        expect(result.message).toContain(message);
    });

    it('fails outside tmux and when tmux fails', () => {
        const outside = runTestViewCommand(['compact-bottom'], {}, fakeTmux().tmux, noLayout);
        expect(outside.ok).toBe(false);
        expect(outside.message).toContain('Not running inside tmux');
        expect(runTestViewCommand([], {}, fakeTmux().tmux, noLayout).ok).toBe(false);
        expect(runTestViewCommand(['compact-bottom'], TMUX_ENV, () => null, noLayout).ok).toBe(false);
    });
});

describe('runTestViewCommand with test-progress installed', () => {
    it('sets the layout through test-progress layout, for this pane', () => {
        const asked: string[][] = [];
        const layout: LayoutRunner = (args) => {
            asked.push(args);
            return { status: 0, output: 'test-progress pane: bottom (pane %5, shown now)' };
        };
        const { tmux, calls } = fakeTmux();

        expect(runTestViewCommand(['bottom'], TMUX_ENV, tmux, layout))
            .toEqual({ ok: true, message: 'test-progress pane: bottom (pane %5, shown now)' });
        expect(runTestViewCommand(['next', '--global'], TMUX_ENV, tmux, layout).ok).toBe(true);
        expect(asked).toEqual([['bottom', '-t', '%5'], ['next', '--global', '-t', '%5']]);
        expect(calls).toEqual([]);   // tmux left to test-progress
    });

    it('passes on a failure', () => {
        const layout: LayoutRunner = () => ({ status: 2, output: 'test-progress layout: not in tmux' });

        expect(runTestViewCommand(['side'], TMUX_ENV, fakeTmux().tmux, layout))
            .toEqual({ ok: false, message: 'test-progress layout: not in tmux' });
    });

    it('still describes the mode itself', () => {
        const layout: LayoutRunner = () => { throw new Error('not called'); };

        expect(runTestViewCommand([], TMUX_ENV, fakeTmux({ pane: 'bottom' }).tmux, layout).message)
            .toBe('Test pane: bottom (set on this pane).');
    });
});

describe('runTestViewCommand without test-progress', () => {
    it('sets a layout itself, and next steps through them all', () => {
        const { tmux, state } = fakeTmux();

        expect(runTestViewCommand(['bottom'], TMUX_ENV, tmux, noLayout).ok).toBe(true);
        expect(state.pane).toBe('bottom');
        for (const mode of ['left', 'top', 'compact-bottom', 'compact-top', 'off', 'right']) {
            runTestViewCommand(['next'], TMUX_ENV, tmux, noLayout);
            expect(state.pane).toBe(mode);
        }
        expect(runTestViewCommand([], TMUX_ENV, tmux, noLayout).message).toBe('Test pane: right (set on this pane).');
        runTestViewCommand(['side'], TMUX_ENV, tmux, noLayout);   // the name before test-progress 1.23.0
        expect(state.pane).toBe('right');
    });
});

describe('test-progress paths', () => {
    it('uses TEST_PROGRESS_DIR, then XDG_STATE_HOME, then ~/.local/state', () => {
        expect(getTestProgressStateDir({ TEST_PROGRESS_DIR: '/runs', XDG_STATE_HOME: '/state' })).toBe('/runs');
        expect(getTestProgressStateDir({ XDG_STATE_HOME: '/state' })).toBe(path.join('/state', 'test-progress'));
        expect(getTestProgressStateDir({})).toBe(path.join(os.homedir(), '.local', 'state', 'test-progress'));
    });

    it.each([
        ['/home/u/ghq/ccstatusline', 'ccstatusline'],
        ['/home/u/.shell', 'shell'],
        ['/home/u/...', 'project']
    ])('names %s %s', (root, project) => {
        expect(getTestProgressProject(root)).toBe(project);
    });
});

describe('readLatestTestRun', () => {
    let stateDir: string;
    let root: string;

    beforeEach(() => {
        stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-test-progress-'));
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-project-'));
    });

    afterEach(() => {
        fs.rmSync(stateDir, { recursive: true, force: true });
        fs.rmSync(root, { recursive: true, force: true });
    });

    // Spaced as Python's json.dumps writes it
    function writeRun(records: (Record<string, unknown> | string)[]): void {
        const projectDir = path.join(stateDir, getTestProgressProject(root));
        const runDir = path.join(projectDir, 'run-1');
        fs.mkdirSync(runDir, { recursive: true });
        const lines = records.map(record => (typeof record === 'string' ? record : JSON.stringify(record).replace(/":/g, '": ').replace(/,"/g, ', "')));
        fs.writeFileSync(path.join(runDir, 'events.jsonl'), `${lines.join('\n')}\n`);
        fs.symlinkSync('run-1', path.join(projectDir, 'latest'));
    }

    const start = (overrides: Record<string, unknown> = {}) => ({ t: 'start', ts: 1, root, cwd: root, kind: 'bun', pid: 4242, host: 'box', ...overrides });
    const result = (n: number, status: string) => ({ t: 'result', ts: 2, n, status, name: `test ${n}`, file: 'a.test.ts' });

    function read(isAlive = true) {
        return readLatestTestRun(root, { env: { TEST_PROGRESS_DIR: stateDir }, hostname: 'box', isAlive: () => isAlive });
    }

    it('is null without runs, and for a run of another root with the same name', () => {
        expect(read()).toBeNull();

        writeRun([start({ root: '/elsewhere/project' })]);
        expect(read()).toBeNull();
    });

    it('is null while the newest run has no start record yet', () => {
        writeRun([]);

        expect(read()).toBeNull();
    });

    it('counts a live run as it goes, with its estimated plan', () => {
        writeRun([
            start(),
            { t: 'plan', ts: 1, total: 10, est: true },
            result(1, 'pass'),
            result(2, 'fail'),
            result(3, 'skip'),
            '{"t": "result", "n": 4, "sta'
        ]);

        expect(read()).toEqual({
            state: 'running',
            done: 3,
            passed: 1,
            failed: 1,
            skipped: 1,
            total: 10,
            totalEstimated: true,
            counted: true,
            exitStatus: null,
            endedAt: null
        });
    });

    it('reads the events again only once they change', () => {
        writeRun([start(), result(1, 'pass')]);
        const eventsPath = path.join(stateDir, getTestProgressProject(root), 'run-1', 'events.jsonl');
        const readFile = vi.spyOn(fs, 'readFileSync');
        try {
            const reads = () => readFile.mock.calls.filter(([file]) => String(file).endsWith('events.jsonl')).length;
            expect(read()?.done).toBe(1);
            expect(read()?.done).toBe(1);
            // Whether its process lives is asked every time
            expect(read(false)?.state).toBe('aborted');
            expect(reads()).toBe(1);

            fs.appendFileSync(eventsPath, `${JSON.stringify(result(2, 'fail'))}\n`);
            expect(read()).toEqual(expect.objectContaining({ done: 2, failed: 1 }));
            expect(reads()).toBe(2);
        } finally {
            readFile.mockRestore();
        }
    });

    it('keeps the largest plan when plans grow', () => {
        writeRun([start(), { t: 'plan', total: 4 }, { t: 'plan', total: 9 }, result(1, 'pass')]);

        expect(read()).toEqual(expect.objectContaining({ total: 9, totalEstimated: false }));
    });

    it('treats a run without an end whose process is gone, or on another host, as aborted', () => {
        writeRun([start(), result(1, 'pass')]);
        expect(read(false)?.state).toBe('aborted');

        expect(readLatestTestRun(root, { env: { TEST_PROGRESS_DIR: stateDir }, hostname: 'other', isAlive: () => true })?.state).toBe('aborted');
    });

    it('reports a finished run from its end record', () => {
        writeRun([start(), result(1, 'pass'), { t: 'end', ts: 1795870929.5, status: 0, passed: 4712, failed: 0, skipped: 4, planned: 4716, aborted: false }]);

        expect(read()).toEqual({
            state: 'passed',
            done: 4716,
            passed: 4712,
            failed: 0,
            skipped: 4,
            total: 4716,
            totalEstimated: false,
            counted: true,
            exitStatus: 0,
            endedAt: 1795870929500
        });
    });

    function setEventsTime(seconds: number): void {
        const eventsPath = path.join(stateDir, getTestProgressProject(root), 'latest', 'events.jsonl');
        fs.utimesSync(eventsPath, seconds, seconds);
    }

    it('dates a killed run by when its events were last written', () => {
        writeRun([start(), result(1, 'pass')]);
        setEventsTime(1_700_000_000);

        expect(read(false)?.endedAt).toBe(1_700_000_000_000);
    });

    it('dates an end record without a time by when its events were last written', () => {
        writeRun([start(), { t: 'end', status: 0, passed: 1, failed: 0, skipped: 0, aborted: false }]);
        setEventsTime(1_700_000_100);

        expect(read()?.endedAt).toBe(1_700_000_100_000);
    });

    it('reports failures and aborts', () => {
        writeRun([start(), { t: 'end', status: 1, passed: 5, failed: 2, skipped: 0, planned: 7, aborted: false }]);
        expect(read()?.state).toBe('failed');
    });

    it('reads an aborted end as aborted', () => {
        writeRun([start(), { t: 'end', status: null, passed: 1, failed: 0, skipped: 0, aborted: true }]);
        expect(read()?.state).toBe('aborted');
    });

    it('judges a generic run, which has no counts, by its exit status', () => {
        writeRun([start({ kind: 'generic' }), { t: 'end', status: 2, passed: 0, failed: 0, skipped: 0, planned: null, aborted: false }]);

        expect(read()).toEqual(expect.objectContaining({ state: 'failed', counted: false, exitStatus: 2 }));
    });
});

describe('findSessionPane', () => {
    const listing = [
        '%1\tclaude\t/work/alpha',
        '%2\tzsh\t/work/beta',
        '%3\t2.1.335\t/work/beta',
        '%4\tclaude\t/work/gamma',
        '%5\tclaude\t/work/gamma'
    ].join('\n');
    const tmux: TmuxRunner = args => (args[0] === 'list-panes' ? listing : null);

    it('trusts TMUX_PANE when the session has it', () => {
        expect(findSessionPane({ TMUX: '/tmp/s,1,0', TMUX_PANE: '%9' }, tmux, ['/work/alpha'])).toEqual({ pane: '%9' });
    });

    it('finds the one pane running claude in the session\'s directory, a native binary included', () => {
        expect(findSessionPane({}, tmux, ['/work/alpha'])).toEqual({ pane: '%1' });
        expect(findSessionPane({}, tmux, ['/work/beta'])).toEqual({ pane: '%3' });
    });

    it('says when no pane or several could be the session\'s', () => {
        expect(findSessionPane({}, tmux, ['/work/delta'])).toEqual({ unresolved: 'none' });
        expect(findSessionPane({}, tmux, ['/work/gamma'])).toEqual({ unresolved: 'ambiguous', count: 2 });
        expect(describeUnresolvedPane({ unresolved: 'none' })).toBe('(none)');
        expect(describeUnresolvedPane({ unresolved: 'ambiguous', count: 2 })).toBe('(2 sessions)');
    });

    it('is null when no tmux server answers', () => {
        expect(findSessionPane({}, () => null, ['/work/alpha'])).toBeNull();
    });
});
