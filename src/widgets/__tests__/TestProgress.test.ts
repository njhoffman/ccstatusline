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

describe('TestProgressWidget', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('shows the mode and the latest run', () => {
        expect(render({ mode: 'compact', run: finished() })).toBe('Tests: compact · ✓4712');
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

        expect(new TestProgressWidget().render({ id: '1', type: 'test-progress' }, { data: { cwd: '/scratch' } }, DEFAULT_SETTINGS)).toBe('Tests: default');
        expect(readRun).toHaveBeenCalledWith('/scratch');
    });

    it('shows a sample in the preview', () => {
        expect(render({ isPreview: true })).toBe('Tests: compact · 2358/4716 ✗1');
    });

    it('is registered', () => {
        const widget = getWidget('test-progress');

        expect(widget).toBeInstanceOf(TestProgressWidget);
        expect(widget?.supportsRawValue()).toBe(true);
        expect(widget?.getHideableStates?.().map(state => state.key)).toEqual(['no-run']);
    });
});
