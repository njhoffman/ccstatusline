import chalk from 'chalk';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
    afterAll,
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi
} from 'vitest';

import type { RenderContext } from '../../types/RenderContext';
import { DEFAULT_SETTINGS } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import { stripSgrCodes } from '../../utils/ansi';
import {
    readTaskCounts,
    resolveNotifyStatus
} from '../../utils/claude-tasks';
import { getColorAnsiCode } from '../../utils/colors';
import * as git from '../../utils/git';
import type {
    TestProgressMode,
    TestRunSummary
} from '../../utils/test-progress';
import * as testProgress from '../../utils/test-progress';
import { getWidget } from '../../utils/widgets';
import {
    TEST_PROGRESS_PRESET,
    TestProgressWidget,
    formatLayout,
    formatNotify,
    formatRunAge,
    formatTestRun,
    getRunFailures
} from '../TestProgress';
import {
    DEFAULT_TEST_FIELDS,
    getTestFields,
    joinTestFields,
    setTestFields
} from '../shared/test-fields';
import { applyFieldsKey } from '../shared/test-fields-editor';

// Named colors take their codes from chalk, which tests run at level 0
const originalChalkLevel = chalk.level;
beforeAll(() => {
    chalk.level = 2;
});
afterAll(() => {
    chalk.level = originalChalkLevel;
});

const code = (color: string) => getColorAnsiCode(color, 'ansi256');
const END = '\x1b[39m';

const finished = (overrides: Partial<TestRunSummary> = {}): TestRunSummary => ({
    state: 'passed',
    done: 4716,
    passed: 4712,
    failed: 0,
    skipped: 4,
    total: 4716,
    totalEstimated: false,
    counted: true,
    exitStatus: 0,
    endedAt: null,
    ...overrides
});

// The text without colors, unless keepColors is set
function render(options: {
    mode?: TestProgressMode | null;
    // The session's pane when it can't be told (mode then unused)
    pane?: testProgress.SessionPane;
    run?: TestRunSummary | null;
    item?: Partial<WidgetItem>;
    isPreview?: boolean;
    keepColors?: boolean;
} = {}): string | null {
    const pane = options.pane ?? (options.mode ? { pane: '%1' } : null);
    const resolveMode = vi.spyOn(testProgress, 'findSessionPane').mockReturnValue(pane);
    vi.spyOn(testProgress, 'resolvePaneMode').mockReturnValue(options.mode ?? null);
    // A spy from an earlier render in the same test keeps its calls
    resolveMode.mockClear();
    const readRun = vi.spyOn(testProgress, 'readLatestTestRun').mockReturnValue(options.run ?? null);
    vi.spyOn(git, 'runGit').mockReturnValue('/repo');
    const context: RenderContext = { isPreview: options.isPreview, data: { cwd: '/repo/src' } };

    const output = new TestProgressWidget().render({ id: '1', type: 'test-progress', ...options.item }, context, DEFAULT_SETTINGS);
    if (!options.isPreview) {
        expect(readRun).toHaveBeenCalledWith('/repo');
    }
    // The layout costs a tmux call, made only while it is shown
    if (options.item?.metadata?.layout === undefined) {
        expect(resolveMode).not.toHaveBeenCalled();
    }
    return output === null || options.keepColors ? output : stripSgrCodes(output);
}

const LAYOUT = { metadata: { layout: 'short' } };

describe('formatTestRun', () => {
    it.each<[string, Partial<TestRunSummary>, string]>([
        ['a running run', { state: 'running', done: 1179, failed: 0, total: 4716 }, '1179/4716'],
        ['an estimated total', { state: 'running', done: 1179, failed: 0, total: 4716, totalEstimated: true }, '1179/~4716'],
        ['running failures', { state: 'running', done: 30, failed: 2, total: 40 }, '30/40 ✗2'],
        ['no plan yet', { state: 'running', done: 12, failed: 0, total: null }, '12'],
        ['an uncounted live run', { state: 'running', done: 0, total: null, counted: false }, 'running'],
        ['a pass', {}, '✓4712'],
        ['a failure', { state: 'failed', failed: 3 }, '✗3'],
        ['an uncounted pass', { counted: false }, '✓'],
        ['an uncounted failure', { state: 'failed', counted: false, exitStatus: 2 }, '✗ exit 2'],
        ['an abort', { state: 'aborted' }, 'aborted']
    ])('formats %s', (_label, overrides, expected) => {
        expect(formatTestRun(finished(overrides))).toBe(expected);
    });

    const drawBar = (percent: number, codes?: { filled: string; empty: string }) => `${codes ? 'C' : ''}${Math.round(percent)}%`;
    const running = finished({ state: 'running', done: 30, failed: 2, total: 40 });

    it('puts the bar before the counts, with or without brackets', () => {
        expect(formatTestRun(running, { drawBar })).toBe('[75%] 30/40 ✗2');
        expect(formatTestRun(running, { drawBar, brackets: false })).toBe('75% 30/40 ✗2');
    });

    it('leaves the done/total out beside the bar in bar-only mode, keeping failures', () => {
        expect(formatTestRun(running, { drawBar, barOnly: true })).toBe('[75%] ✗2');
        // Without a total there is no bar, so the count stays
        expect(formatTestRun({ ...running, total: null }, { drawBar, barOnly: true })).toBe('30 ✗2');
    });

    it('keeps the bar after the run as the passed share, colored by the finished cells', () => {
        const codes = { filled: 'g', empty: 'r' };
        const failed = finished({ state: 'failed', passed: 6, failed: 3, skipped: 1 });
        expect(formatTestRun(failed, { drawBar, barAfterRun: true, finishedCellCodes: codes })).toBe('[C70%] ✗3');
        expect(formatTestRun(finished(), { drawBar, barAfterRun: true, barOnly: true })).toBe('[100%] ✓');
        expect(formatTestRun(finished(), { drawBar, barAfterRun: true })).toBe('[100%] ✓4712');
        // Not without barAfterRun, nor for uncounted or aborted runs
        expect(formatTestRun(finished(), { drawBar })).toBe('✓4712');
        expect(formatTestRun(finished({ counted: false }), { drawBar, barAfterRun: true })).toBe('✓');
        expect(formatTestRun(finished({ state: 'aborted' }), { drawBar, barAfterRun: true })).toBe('aborted');
    });

    it('paints the marks and the numbers as separate parts', () => {
        const paint = (text: string, part: { key: string }) => `<${part.key}:${text}>`;
        expect(formatTestRun(finished(), { paint })).toBe('<passed:✓><count:4712>');
        expect(formatTestRun(running, { paint })).toBe('<count:30/40> <failed:✗><count:2>');
        expect(formatTestRun(finished({ state: 'failed', counted: false, exitStatus: 2 }), { paint })).toBe('<failed:✗> exit 2');
    });
});

describe('formatLayout', () => {
    it.each<[TestProgressMode, string, string]>([
        ['default', 'right', 'pane right'],
        ['left', 'left', 'pane left'],
        ['bottom', 'bottom', 'pane bottom'],
        ['compact-bottom', 'compact bottom', 'compact bottom'],
        ['compact-top', 'compact top', 'compact top'],
        ['verbose', 'verbose', 'pane verbose'],
        ['off', 'off', 'pane off']
    ])('names %s', (mode, short, long) => {
        expect(formatLayout(mode, 'short')).toBe(short);
        expect(formatLayout(mode, 'long')).toBe(long);
    });
});

describe('notifications and tasks', () => {
    const widget = new TestProgressWidget();
    const item: WidgetItem = {
        id: 't',
        type: 'test-progress',
        metadata: { layout: 'long', idleFields: JSON.stringify([['notify', ' · '], ['layout', ' · '], ['tasks', ' · '], ['result', '']]) }
    };
    const environment = process.env;
    let runtime: string;

    const write = (tasks: object) => {
        fs.writeFileSync(path.join(runtime, 'claude', 'tasks-s-1.json'), JSON.stringify(tasks));
    };
    const render = (metadata: Record<string, string> = {}) => widget.render(
        { ...item, metadata: { ...item.metadata, ...metadata } },
        { data: { session_id: 's-1' } },
        DEFAULT_SETTINGS
    );

    beforeEach(() => {
        runtime = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-tasks-'));
        fs.mkdirSync(path.join(runtime, 'claude'));
        process.env = { ...environment };
        process.env.XDG_RUNTIME_DIR = runtime;
        process.env.TMUX = '/tmp/none,1,0';
        process.env.TMUX_PANE = '%1';
        process.env.TEST_PROGRESS_PANE = '0';
        process.env.CLAUDE_NOTIFY = 'all';
        vi.spyOn(git, 'runGit').mockReturnValue('/tmp/proj');
        vi.spyOn(testProgress, 'readLatestTestRun').mockReturnValue(finished({ passed: 1016 }));
    });
    afterEach(() => {
        process.env = environment;
        vi.restoreAllMocks();
        fs.rmSync(runtime, { recursive: true, force: true });
    });

    it('shows the bell, the layout and the running tasks', () => {
        write({ running: 4, ended: 9, pid: process.pid });
        expect(stripSgrCodes(render() ?? '')).toBe('Tests: \u{F0D59} (all) · pane off · 4 · ✓1016');
        expect(render()).toContain(`${code('cyan')}\u{F0D59}${END} ${code('brightBlack')}(all)${END}`);
        expect(render()).toContain(`${code('white')}4${END}`);
    });

    it('counts the ended tasks when none runs, or when what counts them is gone', () => {
        write({ running: 0, ended: 9, pid: process.pid });
        expect(render()).toContain(`${code('brightBlack')}9${END}`);
        write({ running: 2, ended: 9, pid: 2 ** 30 });
        expect(stripSgrCodes(render() ?? '')).toContain(' · 9 · ');
        write({ running: 0, ended: 0, pid: process.pid });
        expect(stripSgrCodes(render() ?? '')).toContain('pane off · ✓1016');
        fs.rmSync(path.join(runtime, 'claude', 'tasks-s-1.json'));
        expect(stripSgrCodes(render() ?? '')).toContain('pane off · ✓1016');
    });

    it('colors each status and the word by their parts', () => {
        process.env.CLAUDE_NOTIFY = 'off';
        expect(render()).toContain(`${code('brightBlack')}\u{F0E81}${END}`);
        expect(render({ 'color.notifyOff': 'red', 'color.notifyWord': 'blue' })).toContain(`${code('red')}\u{F0E81}${END} ${code('blue')}(off)${END}`);
    });

    it('shows the icon, the word or both', () => {
        expect(formatNotify('tests', 'both')).toBe('\u{F0E81} (tests)');
        expect(formatNotify('tests', 'icon')).toBe('\u{F0E81}');
        expect(formatNotify('tests', 'word')).toBe('(tests)');
        let next = widget.handleEditorAction('cycle-notify', item);
        expect(next?.metadata?.notify).toBe('icon');
        next = next && widget.handleEditorAction('cycle-notify', next);
        expect(next?.metadata?.notify).toBe('word');
        next = next && widget.handleEditorAction('cycle-notify', next);
        expect(next?.metadata?.notify).toBeUndefined();
    });

    it('reads the status from tmux, all when unset', () => {
        const env = {};
        expect(resolveNotifyStatus('%1', env, () => 'tests')).toBe('tests');
        expect(resolveNotifyStatus('%1', env, () => '')).toBe('all');
        expect(resolveNotifyStatus('%1', env, () => null)).toBeNull();
        expect(resolveNotifyStatus('%1', { CLAUDE_NOTIFY: 'off' }, () => 'all')).toBe('off');
    });

    it('takes no path from a session id', () => {
        expect(readTaskCounts('../s-1')).toBeNull();
    });
});

describe('formatRunAge', () => {
    const now = 1_800_000_000_000;

    it.each<[string, number, string]>([
        ['under a minute', 59_000, 'just now'],
        ['minutes', 12 * 60_000 + 59_000, '12m ago'],
        ['hours', 3 * 3_600_000 + 1_000, '3h ago'],
        ['days', 2 * 86_400_000, '2d ago'],
        ['a clock behind the run', -5_000, 'just now']
    ])('formats %s', (_label, age, expected) => {
        expect(formatRunAge(now - age, now)).toBe(expected);
    });

    it('drops the "ago" in the short style', () => {
        expect(formatRunAge(now - 3 * 60_000, now, 'short')).toBe('3m');
        expect(formatRunAge(now - 5 * 3_600_000, now, 'short')).toBe('5h');
        expect(formatRunAge(now - 1_000, now, 'short')).toBe('now');
    });
});

describe('TestProgressWidget', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('shows the latest run, and the layout only when l turns it on', () => {
        expect(render({ mode: 'compact-bottom', run: finished() })).toBe('Tests: ✓4712');
        expect(render({ mode: 'compact-bottom', run: finished(), item: LAYOUT })).toBe('Tests: compact bottom · ✓4712');
        expect(render({ mode: 'compact-bottom', run: finished(), item: { metadata: { layout: 'long' } } })).toBe('Tests: compact bottom · ✓4712');
    });

    it('names the default pane on the right once the layout is on', () => {
        expect(render({ mode: 'default', run: finished(), item: LAYOUT })).toBe('Tests: right · ✓4712');
        expect(render({ mode: 'default', item: { metadata: { layout: 'long' } } })).toBe('Tests: pane right');
    });

    it('says how long ago a finished run ended', () => {
        vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);

        expect(render({ mode: 'compact-bottom', run: finished({ endedAt: 1_800_000_000_000 - 12 * 60_000 }), item: LAYOUT })).toBe('Tests: compact bottom · ✓4712 · 12m ago');
        expect(render({ mode: null, run: finished({ state: 'aborted', endedAt: 1_800_000_000_000 - 2 * 3_600_000 }) })).toBe('Tests: aborted · 2h ago');
    });

    it('shortens or leaves out the time since with t', () => {
        vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
        const run = finished({ endedAt: 1_800_000_000_000 - 3 * 60_000 });
        expect(render({ run, item: { metadata: { age: 'short' } } })).toBe('Tests: ✓4712 · 3m');
        expect(render({ run, item: { metadata: { age: 'off' } } })).toBe('Tests: ✓4712');
    });

    it('hides a run that ended over 30 minutes ago when stale-run is hidden', () => {
        vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
        const item = { metadata: { hide: 'stale-run' } };

        expect(render({ mode: 'compact-bottom', run: finished({ endedAt: 1_800_000_000_000 - 31 * 60_000 }), item })).toBeNull();
        expect(render({ mode: 'compact-bottom', run: finished({ endedAt: 1_800_000_000_000 - 29 * 60_000 }), item })).toBe('Tests: ✓4712 · 29m ago');
        expect(render({ mode: 'compact-bottom', run: finished({ state: 'running', endedAt: null }), item })).toBe('Tests: 4716/4716');
    });

    it('shows the layout alone before any run, when it is on', () => {
        expect(render({ mode: 'verbose', item: LAYOUT })).toBe('Tests: verbose');
        expect(render({ mode: 'verbose' })).toBeNull();
    });

    it('shows the run alone outside tmux', () => {
        expect(render({ mode: null, run: finished({ state: 'failed', failed: 1 }) })).toBe('Tests: ✗1');
    });

    it('shows nothing outside tmux without a run', () => {
        expect(render({ mode: null })).toBeNull();
    });

    it('hides without a run when no-run is hidden', () => {
        expect(render({ mode: 'compact-bottom', item: { metadata: { hide: 'no-run', layout: 'short' } } })).toBeNull();
        expect(render({ mode: 'compact-bottom', run: finished(), item: { metadata: { hide: 'no-run', layout: 'short' } } })).toBe('Tests: compact bottom · ✓4712');
    });

    it('drops the label in raw value mode and honors an edited one', () => {
        expect(render({ mode: 'off', run: finished(), item: { rawValue: true, metadata: { layout: 'short' } } })).toBe('off · ✓4712');
        expect(render({ mode: 'off', item: { metadata: { label: 'T ', layout: 'short' } } })).toBe('T off');
    });

    it('falls back to the session directory outside git', () => {
        vi.spyOn(testProgress, 'findSessionPane').mockReturnValue({ pane: '%1' });
        vi.spyOn(testProgress, 'resolvePaneMode').mockReturnValue('default');
        const readRun = vi.spyOn(testProgress, 'readLatestTestRun').mockReturnValue(null);
        vi.spyOn(git, 'runGit').mockReturnValue(null);

        expect(new TestProgressWidget().render({ id: '1', type: 'test-progress' }, { data: { cwd: '/scratch' } }, DEFAULT_SETTINGS)).toBeNull();
        expect(readRun).toHaveBeenCalledWith('/scratch');
    });

    it('shows (none) or (2 sessions) for the layout when the session\'s pane can\'t be told', () => {
        expect(render({ pane: { unresolved: 'none' }, run: finished(), item: LAYOUT })).toBe('Tests: (none) · ✓4712');
        expect(render({ pane: { unresolved: 'ambiguous', count: 2 }, item: LAYOUT })).toBe('Tests: (2 sessions)');
    });

    it('shows nothing with no run and the layout off', () => {
        expect(render({ mode: 'default' })).toBeNull();
        expect(render({ mode: 'verbose', run: finished(), item: LAYOUT })).toBe('Tests: verbose · ✓4712');
    });

    it('colors ✓ green and ✗ red by default, leaving the numbers in the widget color', () => {
        expect(render({ run: finished(), keepColors: true })).toBe(`Tests: ${code('green')}✓${END}4712`);
        expect(render({ run: finished({ state: 'failed', failed: 3 }), keepColors: true })).toBe(`Tests: ${code('red')}✗${END}3`);
    });

    it('colors the numbers, time and layout when given colors, and nothing with part colors off', () => {
        vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
        const run = finished({ endedAt: 1_800_000_000_000 - 3 * 60_000 });
        const yellow = code('yellow');
        const blue = code('blue');
        const magenta = code('magenta');
        const metadata = { 'layout': 'short', 'color.count': 'yellow', 'color.age': 'blue', 'color.layout': 'magenta' };
        expect(render({ mode: 'bottom', run, item: { metadata }, keepColors: true }))
            .toBe(`Tests: ${magenta}bottom${END} · ${code('green')}✓${END}${yellow}4712${END} · ${blue}3m ago${END}`);
        expect(render({ run, item: { metadata: { partColors: 'off' } }, keepColors: true })).toBe('Tests: ✓4712 · 3m ago');
        expect(render({ run, item: { metadata: { 'color.passed': 'widget' } }, keepColors: true })).toBe('Tests: ✓4712 · 3m ago');
    });

    it('draws nothing in color at No Color', () => {
        const output = new TestProgressWidget().render({ id: '1', type: 'test-progress' }, { isPreview: true }, { ...DEFAULT_SETTINGS, colorLevel: 0 });
        expect(output).toBe(stripSgrCodes(output ?? ''));
    });

    it('draws a bar for the share done while a run goes, when b turns it on', () => {
        const widget = new TestProgressWidget();
        const toggled = widget.handleEditorAction('cycle-bar', { id: '1', type: 'test-progress' });
        expect(toggled?.metadata).toEqual({ bar: 'true' });
        expect(widget.getEditorDisplay(toggled ?? { id: '1', type: 'test-progress' }).modifierText).toBe('(bar)');
        expect(widget.hasProgressBar()).toBe(true);

        const running = { ...finished(), state: 'running' as const, done: 2458, total: 4916, failed: 2, endedAt: null };
        expect(render({ run: running, item: { metadata: { bar: 'true' } } })).toBe('Tests: [█████░░░░░] 2458/4916 ✗2');
        expect(render({ run: running, item: { metadata: { bar: 'true', barStyle: 'ascii' } } })).toBe('Tests: [#####-----] 2458/4916 ✗2');
        // No bar without a total, nor once the run has ended
        expect(render({ run: { ...running, total: null }, item: { metadata: { bar: 'true' } } })).toBe('Tests: 2458 ✗2');
        expect(render({ run: finished(), item: { metadata: { bar: 'true' } } })).toBe('Tests: ✓4712');
        expect(render({ run: running })).toBe('Tests: 2458/4916 ✗2');
    });

    it('sets the bar width, bar-only and brackets', () => {
        const running = { ...finished(), state: 'running' as const, done: 2458, total: 4916, failed: 2, endedAt: null };
        expect(render({ run: running, item: { metadata: { bar: 'true', barWidth: '4', barStyle: 'ascii' } } })).toBe('Tests: [##--] 2458/4916 ✗2');
        expect(render({ run: running, item: { metadata: { bar: 'true', barStyle: 'ascii', barOnly: 'true', brackets: 'off' } } })).toBe('Tests: #####----- ✗2');
        // Out-of-range widths are held to 1-40
        expect(render({ run: running, item: { metadata: { bar: 'true', barWidth: '99', barStyle: 'ascii' } } })?.length).toBe('Tests: [] 2458/4916 ✗2'.length + 40);
    });

    it('keeps the bar after the run with bar always, its passed cells green and failed cells red', () => {
        const failed = finished({ state: 'failed', passed: 5, failed: 5, skipped: 0 });
        const item = { metadata: { bar: 'always', barStyle: 'ascii' } };
        expect(render({ run: failed, item })).toBe('Tests: [#####-----] ✗5');
        const colored = render({ run: failed, item, keepColors: true }) ?? '';
        expect(colored).toContain(`${code('green')}#`);
        expect(colored).toContain(`${code('red')}-`);
    });

    it('cycles bar, time and layout, and offers the bar keys only while a bar shows', () => {
        const widget = new TestProgressWidget();
        const base: WidgetItem = { id: '1', type: 'test-progress' };
        const cycle = (action: string, steps: number) => {
            const seen: (Record<string, string> | undefined)[] = [];
            let item = base;
            for (let i = 0; i < steps; i++) {
                item = widget.handleEditorAction(action, item) ?? item;
                seen.push(item.metadata);
            }
            return seen;
        };
        expect(cycle('cycle-bar', 3)).toEqual([{ bar: 'true' }, { bar: 'always' }, undefined]);
        expect(cycle('cycle-age', 3)).toEqual([{ age: 'short' }, { age: 'off' }, undefined]);
        expect(cycle('cycle-layout', 3)).toEqual([{ layout: 'short' }, { layout: 'long' }, undefined]);
        expect(widget.handleEditorAction('toggle-brackets', base)?.metadata).toEqual({ brackets: 'off' });
        expect(widget.handleEditorAction('toggle-bar-only', base)?.metadata).toEqual({ barOnly: 'true' });
        // The bar width and part colors open editors
        expect(widget.handleEditorAction('edit-bar-width', base)).toBeNull();
        expect(widget.handleEditorAction('edit-part-colors', base)).toBeNull();

        const keys = (item: WidgetItem) => widget.getCustomKeybinds(item).map(keybind => keybind.key);
        expect(keys(base)).toEqual(['b', 't', 'l', 'i', 'p', 'F']);
        expect(keys({ ...base, metadata: { bar: 'true' } })).toEqual(['b', 'w', 'n', 's', 't', 'l', 'i', 'p', 'F']);
        expect(widget.getEditorDisplay({ ...base, metadata: { bar: 'always', barWidth: '20', barOnly: 'true', brackets: 'off', layout: 'long', age: 'off', partColors: 'off' } }).modifierText)
            .toBe('(bar always 20 only no [], layout long, no time, no part colors)');
    });

    it('shows a sample in the preview', () => {
        expect(render({ isPreview: true })).toBe('Tests: 2358/4716 ✗1');
        expect(render({ isPreview: true, item: LAYOUT })).toBe('Tests: compact bottom · 2358/4716 ✗1');
        // With the bar kept after the run, a finished run shows, its failures
        // keeping the bar short of full
        expect(render({ isPreview: true, item: { metadata: { bar: 'always', barStyle: 'ascii' } } })).toBe('Tests: [#########-] ✗3 · 12m ago');
    });

    it('is registered', () => {
        const widget = getWidget('test-progress');

        expect(widget).toBeInstanceOf(TestProgressWidget);
        expect(widget?.supportsRawValue()).toBe(true);
        expect(widget?.getHideableStates?.().map(state => state.key)).toEqual(['no-run', 'stale-run']);
    });
});

describe('field lists', () => {
    // render() spies on git and test-progress; other files must get them back
    afterEach(() => {
        vi.restoreAllMocks();
    });

    const fields = (state: 'idle' | 'running', list: [string, string][]) => ({ [state === 'idle' ? 'idleFields' : 'runningFields']: JSON.stringify(list) });
    const running = finished({ state: 'running', done: 30, passed: 27, failed: 2, skipped: 1, total: 40 });

    it('shows each state in its own fields and separators', () => {
        const item = { metadata: { ...LAYOUT.metadata, bar: 'true', ...fields('running', [['bar', ' '], ['progress', ' · '], ['failed', '']]), ...fields('idle', [['layout', ' * '], ['total', ' * '], ['age', '']]) } };
        expect(render({ run: running, mode: 'right', item })).toMatch(/^Tests: \[.{10}\] 30\/40 · ✗2$/);
        expect(render({ run: finished({ endedAt: Date.now() - 12 * 60 * 1000 }), mode: 'right', item })).toBe('Tests: right * 4716 * 12m ago');
    });

    it('drops a field with nothing to show along with its separator', () => {
        const item = { metadata: fields('running', [['layout', ' · '], ['progress', ' | '], ['failed', ' / '], ['percent', '']]) };
        expect(render({ run: finished({ state: 'running', done: 10, failed: 0, total: 40 }), item })).toBe('Tests: 10/40 | 25%');
    });

    it('renders every field', () => {
        const all: [string, string][] = ['passed', 'failed', 'skipped', 'total', 'percent'].map(field => [field, ' ']);
        expect(render({ run: running, item: { metadata: fields('running', all) } })).toBe('Tests: ✓27 ✗2 1 skipped 40 75%');
        expect(render({ run: finished({ failed: 0 }), item: { metadata: fields('idle', [['percent', ' '], ['result', '']]) } })).toBe('Tests: 100% ✓4712');
    });

    it('hides when no field has anything to show', () => {
        expect(render({ run: running, item: { metadata: fields('running', []) } })).toBeNull();
    });

    it('keeps the default lists out of the metadata, and ignores a broken stored list', () => {
        const base: WidgetItem = { id: '1', type: 'test-progress' };
        expect(setTestFields(base, 'idle', DEFAULT_TEST_FIELDS.idle).metadata).toBeUndefined();
        const custom = setTestFields(base, 'running', [{ field: 'percent', separator: '' }]);
        expect(getTestFields(custom, 'running')).toEqual([{ field: 'percent', separator: '' }]);
        expect(getTestFields({ ...base, metadata: { idleFields: 'not json' } }, 'idle')).toEqual(DEFAULT_TEST_FIELDS.idle);
        expect(getTestFields({ ...base, metadata: { idleFields: '[["nope"," "],["age",""]]' } }, 'idle')).toEqual([{ field: 'age', separator: '' }]);
        expect(new TestProgressWidget().getEditorDisplay(custom).modifierText).toContain('running: percent');
    });

    it('joins with the separator of the shown field before each', () => {
        const list = [{ field: 'layout', separator: ' A ' }, { field: 'bar', separator: ' B ' }, { field: 'age', separator: '' }] as const;
        expect(joinTestFields([...list], field => (field === 'bar' ? null : field))).toBe('layout A age');
    });

    it('edits a list: cycle a field, its separator, add, delete and move', () => {
        const list = [{ field: 'layout' as const, separator: ' ' }, { field: 'age' as const, separator: '' }];
        expect(applyFieldsKey(list, 0, 'next')?.fields[0]?.field).toBe('tasks');
        expect(applyFieldsKey(list, 0, 'previous')?.fields[0]?.field).toBe('notify');
        expect(applyFieldsKey(list, 0, 'separator')?.fields[0]?.separator).toBe(' · ');
        expect(applyFieldsKey(list, 0, 'add')).toEqual({ fields: [list[0], { field: 'notify', separator: ' ' }, list[1]], selected: 1 });
        expect(applyFieldsKey(list, 1, 'delete')).toEqual({ fields: [list[0]], selected: 0 });
        expect(applyFieldsKey(list, 1, 'up')).toEqual({ fields: [list[1], list[0]], selected: 0 });
        expect(applyFieldsKey(list, 1, 'down')).toBeNull();
        expect(applyFieldsKey([], 0, 'add')).toEqual({ fields: [{ field: 'notify', separator: ' ' }], selected: 0 });
    });
});

describe('Test Progress thresholds', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it.each<[string, TestRunSummary | null, number | null]>([
        ['no run', null, null],
        ['a passed run', finished(), 0],
        ['a failed run', finished({ state: 'failed', passed: 4709, failed: 3, exitStatus: 1 }), 3],
        ['a failed run with no failed test', finished({ state: 'failed', failed: 0, exitStatus: 2 }), 1],
        ['a running run', finished({ state: 'running', done: 30, failed: 2, total: 40, endedAt: null }), 2],
        ['a running run without counts', finished({ state: 'running', counted: false, passed: 0, failed: 0, skipped: 0 }), null],
        ['a passed run without counts', finished({ counted: false, passed: 0, failed: 0, skipped: 0 }), 0],
        ['a failed run without counts', finished({ state: 'failed', counted: false, passed: 0, failed: 0, skipped: 0, exitStatus: 1 }), 1],
        ['an aborted run', finished({ state: 'aborted', failed: 2 }), null]
    ])('counts the failures of %s', (_label, run, expected) => {
        expect(getRunFailures(run)).toBe(expected);
    });

    it('reads the project\'s latest run', () => {
        const readRun = vi.spyOn(testProgress, 'readLatestTestRun').mockReturnValue(finished({ state: 'failed', failed: 4 }));
        vi.spyOn(git, 'runGit').mockReturnValue('/repo');
        const value = new TestProgressWidget().getNumericValue({ data: { cwd: '/repo/src' } }, { id: '1', type: 'test-progress' });
        expect(value).toBe(4);
        expect(readRun).toHaveBeenCalledWith('/repo');
    });

    it('gives the preview sample\'s failures', () => {
        const widget = new TestProgressWidget();
        expect(widget.getNumericValue({ isPreview: true }, { id: '1', type: 'test-progress' })).toBe(1);
        expect(widget.getNumericValue({ isPreview: true }, { id: '1', type: 'test-progress', metadata: { bar: 'always' } })).toBe(3);
    });

    it('offers green with no failures and red from the first', () => {
        expect(new TestProgressWidget().getThresholdPreset({ id: '1', type: 'test-progress' })).toEqual(TEST_PROGRESS_PRESET);
        expect(TEST_PROGRESS_PRESET).toEqual([
            { value: 0, color: 'green' },
            { value: 1, color: 'red' }
        ]);
    });
});
