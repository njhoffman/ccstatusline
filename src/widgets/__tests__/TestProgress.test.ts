import {
    afterEach,
    describe,
    expect,
    it,
    vi
} from 'vitest';

import type { RenderContext } from '../../types/RenderContext';
import { DEFAULT_SETTINGS } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import * as git from '../../utils/git';
import type {
    TestProgressMode,
    TestRunSummary
} from '../../utils/test-progress';
import * as testProgress from '../../utils/test-progress';
import { getWidget } from '../../utils/widgets';
import {
    TestProgressWidget,
    formatRunAge,
    formatTestRun
} from '../TestProgress';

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

function render(options: {
    mode?: TestProgressMode | null;
    run?: TestRunSummary | null;
    item?: Partial<WidgetItem>;
    isPreview?: boolean;
} = {}): string | null {
    vi.spyOn(testProgress, 'resolveTestProgressMode').mockReturnValue(options.mode ?? null);
    const readRun = vi.spyOn(testProgress, 'readLatestTestRun').mockReturnValue(options.run ?? null);
    vi.spyOn(git, 'runGit').mockReturnValue('/repo');
    const context: RenderContext = { isPreview: options.isPreview, data: { cwd: '/repo/src' } };

    const output = new TestProgressWidget().render({ id: '1', type: 'test-progress', ...options.item }, context, DEFAULT_SETTINGS);
    if (!options.isPreview) {
        expect(readRun).toHaveBeenCalledWith('/repo');
    }
    return output;
}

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
});

describe('TestProgressWidget', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('shows the mode and the latest run', () => {
        expect(render({ mode: 'compact', run: finished() })).toBe('Tests: compact · ✓4712');
    });

    it('says how long ago a finished run ended', () => {
        vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);

        expect(render({ mode: 'compact', run: finished({ endedAt: 1_800_000_000_000 - 12 * 60_000 }) })).toBe('Tests: compact · ✓4712 · 12m ago');
        expect(render({ mode: null, run: finished({ state: 'aborted', endedAt: 1_800_000_000_000 - 2 * 3_600_000 }) })).toBe('Tests: aborted · 2h ago');
    });

    it('hides a run that ended over 30 minutes ago when stale-run is hidden', () => {
        vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
        const item = { metadata: { hide: 'stale-run' } };

        expect(render({ mode: 'compact', run: finished({ endedAt: 1_800_000_000_000 - 31 * 60_000 }), item })).toBeNull();
        expect(render({ mode: 'compact', run: finished({ endedAt: 1_800_000_000_000 - 29 * 60_000 }), item })).toBe('Tests: compact · ✓4712 · 29m ago');
        expect(render({ mode: 'compact', run: finished({ state: 'running', endedAt: null }), item })).toBe('Tests: compact · 4716/4716');
    });

    it('shows the mode alone before any run', () => {
        expect(render({ mode: 'verbose' })).toBe('Tests: verbose');
    });

    it('shows the run alone outside tmux', () => {
        expect(render({ mode: null, run: finished({ state: 'failed', failed: 1 }) })).toBe('Tests: ✗1');
    });

    it('shows nothing outside tmux without a run', () => {
        expect(render({ mode: null })).toBeNull();
    });

    it('hides without a run when no-run is hidden', () => {
        expect(render({ mode: 'compact', item: { metadata: { hide: 'no-run' } } })).toBeNull();
        expect(render({ mode: 'compact', run: finished(), item: { metadata: { hide: 'no-run' } } })).toBe('Tests: compact · ✓4712');
    });

    it('drops the label in raw value mode and honors an edited one', () => {
        expect(render({ mode: 'off', run: finished(), item: { rawValue: true } })).toBe('off · ✓4712');
        expect(render({ mode: 'off', item: { metadata: { label: 'T ' } } })).toBe('T off');
    });

    it('falls back to the session directory outside git', () => {
        vi.spyOn(testProgress, 'resolveTestProgressMode').mockReturnValue('default');
        const readRun = vi.spyOn(testProgress, 'readLatestTestRun').mockReturnValue(null);
        vi.spyOn(git, 'runGit').mockReturnValue(null);

        expect(new TestProgressWidget().render({ id: '1', type: 'test-progress' }, { data: { cwd: '/scratch' } }, DEFAULT_SETTINGS)).toBeNull();
        expect(readRun).toHaveBeenCalledWith('/scratch');
    });

    it('leaves out the default mode, and shows nothing with no run besides', () => {
        expect(render({ mode: 'default', run: finished() })).toBe('Tests: ✓4712');
        expect(render({ mode: 'default' })).toBeNull();
        expect(render({ mode: 'verbose', run: finished() })).toBe('Tests: verbose · ✓4712');
    });

    it('draws a bar for the share done while a run goes, when b turns it on', () => {
        const widget = new TestProgressWidget();
        const toggled = widget.handleEditorAction('toggle-bar', { id: '1', type: 'test-progress' });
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

    it('shows a sample in the preview', () => {
        expect(render({ isPreview: true })).toBe('Tests: compact · 2358/4716 ✗1');
    });

    it('is registered', () => {
        const widget = getWidget('test-progress');

        expect(widget).toBeInstanceOf(TestProgressWidget);
        expect(widget?.supportsRawValue()).toBe(true);
        expect(widget?.getHideableStates?.().map(state => state.key)).toEqual(['no-run', 'stale-run']);
    });
});
