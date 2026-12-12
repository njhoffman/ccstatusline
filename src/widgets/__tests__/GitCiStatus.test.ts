import {
    describe,
    expect,
    it,
    vi
} from 'vitest';

import type { RenderContext } from '../../types/RenderContext';
import {
    DEFAULT_SETTINGS,
    type Settings
} from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import type {
    GitCiChecks,
    GitCiJob,
    GitCiState
} from '../../utils/git-review-cache';
import {
    CI_PARTS,
    GitCiStatusWidget,
    type GitCiStatusWidgetDeps
} from '../GitCiStatus';

function prWithChecks(state: GitCiState, failing: number, pending: number, success: number) {
    return {
        number: 123,
        reviewDecision: '',
        state: 'OPEN',
        title: 'Fix authentication bug',
        url: 'https://github.com/owner/repo/pull/123',
        checks: { state, failing, pending, success }
    };
}

const PASSING_PR = prWithChecks('passing', 0, 0, 5);

function createDeps(overrides: Partial<GitCiStatusWidgetDeps> = {}): GitCiStatusWidgetDeps {
    return {
        getCachedGitCiChecks: () => PASSING_PR.checks,
        getProcessCwd: () => '/tmp/process-cwd',
        isInsideGitWorkTree: () => true,
        resolveGitCwd: context => context.data?.cwd,
        ...overrides
    };
}

function render(
    options: { cwd?: string; hide?: string; isPreview?: boolean; rawValue?: boolean } = {},
    depOverrides: Partial<GitCiStatusWidgetDeps> = {}
): string | null {
    const widget = new GitCiStatusWidget(createDeps(depOverrides));
    const context: RenderContext = {
        data: options.cwd ? { cwd: options.cwd } : undefined,
        isPreview: options.isPreview
    };
    const item: WidgetItem = {
        id: 'git-ci-status',
        metadata: options.hide === undefined ? undefined : { hide: options.hide },
        rawValue: options.rawValue,
        type: 'git-ci-status'
    };
    return widget.render(item, context, DEFAULT_SETTINGS);
}

describe('GitCiStatusWidget', () => {
    it('renders preview', () => {
        expect(render({ isPreview: true })).toBe('✗1 ●1 ✓5');
    });

    it('renders preview rawValue as the state word', () => {
        expect(render({ isPreview: true, rawValue: true })).toBe('failing');
    });

    it.each([
        ['all green', prWithChecks('passing', 0, 0, 5), '✓5'],
        ['failing only', prWithChecks('failing', 1, 0, 4), '✗1 ✓4'],
        ['pending only', prWithChecks('pending', 0, 3, 2), '●3 ✓2'],
        ['mixed', prWithChecks('failing', 1, 1, 97), '✗1 ●1 ✓97'],
        ['zeros are hidden', prWithChecks('failing', 2, 0, 0), '✗2']
    ])('renders %s as non-zero glyph + count', (_label, pr, expected) => {
        expect(render({ cwd: '/tmp/repo' }, { getCachedGitCiChecks: () => pr.checks })).toBe(expected);
    });

    it('falls back to ✓0 when only skipped/neutral checks exist', () => {
        const allIgnored = prWithChecks('passing', 0, 0, 0);
        expect(render({ cwd: '/tmp/repo' }, { getCachedGitCiChecks: () => allIgnored.checks })).toBe('✓0');
    });

    it.each([
        ['passing', prWithChecks('passing', 0, 0, 5), 'passing'],
        ['failing', prWithChecks('failing', 1, 0, 4), 'failing'],
        ['pending', prWithChecks('pending', 0, 3, 2), 'pending']
    ])('renders rawValue %s as the state word', (_label, pr, expected) => {
        expect(render({ cwd: '/tmp/repo', rawValue: true }, { getCachedGitCiChecks: () => pr.checks })).toBe(expected);
    });

    it('renders "-" when there are no checks', () => {
        expect(render({ cwd: '/tmp/repo' }, { getCachedGitCiChecks: () => null })).toBe('-');
    });

    it('returns (no git) when not in a git repo', () => {
        expect(render({ cwd: '/x' }, { isInsideGitWorkTree: () => false })).toBe('(no git)');
    });

    it('returns null when the no-git state is enabled and not in a git repo', () => {
        expect(render({ cwd: '/x', hide: 'no-git' }, { isInsideGitWorkTree: () => false })).toBeNull();
    });

    it('declares the no-git and no-data hideable states', () => {
        expect(new GitCiStatusWidget(createDeps()).getHideableStates().map(state => state.key))
            .toEqual(['no-git', 'no-data']);
    });

    it('returns null when the no-data state is enabled and there are no checks', () => {
        expect(render({ cwd: '/tmp/repo', hide: 'no-data' }, { getCachedGitCiChecks: () => null })).toBeNull();
    });

    // The two gates cover different conditions, so neither may stand in for the
    // other.
    it('keeps rendering "-" when only the no-git state is enabled', () => {
        expect(render({ cwd: '/tmp/repo', hide: 'no-git' }, { getCachedGitCiChecks: () => null })).toBe('-');
    });

    it('keeps rendering (no git) when only the no-data state is enabled', () => {
        expect(render({ cwd: '/x', hide: 'no-data' }, { isInsideGitWorkTree: () => false })).toBe('(no git)');
    });

    it.each([
        ['outside a repo', { isInsideGitWorkTree: () => false }],
        ['with no check data', { getCachedGitCiChecks: () => null }]
    ])('returns null %s when both states are enabled', (_label, depOverrides) => {
        expect(render({ cwd: '/tmp/repo', hide: 'no-git,no-data' }, depOverrides)).toBeNull();
    });

    it('uses process cwd when repo path is omitted', () => {
        const getCachedGitCiChecks = vi.fn(() => PASSING_PR.checks);
        render({}, { getCachedGitCiChecks, resolveGitCwd: () => undefined });
        expect(getCachedGitCiChecks).toHaveBeenCalledWith('/tmp/process-cwd', { context: expect.objectContaining({}) as unknown });
    });

    describe('job names', () => {
        const namesItem: WidgetItem = { id: 'ci', type: 'git-ci-status', metadata: { jobs: 'names' } };
        const renderNames = (checks: GitCiChecks, rawValue = false) => (
            new GitCiStatusWidget(createDeps({ getCachedGitCiChecks: () => checks }))
                .render({ ...namesItem, rawValue }, { data: { cwd: '/tmp/repo' } }, DEFAULT_SETTINGS)
        );
        const jobs: GitCiJob[] = [{ name: 'Build', state: 'failing' }, { name: 'Unit Tests', state: 'pending' }, { name: 'Lint', state: 'passing' }];

        it('lists the jobs with their state', () => {
            expect(renderNames({ state: 'failing', failing: 1, pending: 1, success: 1, jobs })).toBe('✗Build ●Unit Tests ✓Lint');
        });

        it('falls back to the counts without names', () => {
            expect(renderNames({ state: 'passing', failing: 0, pending: 0, success: 3 })).toBe('✓3');
            expect(renderNames({ state: 'passing', failing: 0, pending: 0, success: 0, jobs: [] })).toBe('✓0');
        });

        it('keeps the state word for the raw value', () => {
            expect(renderNames({ state: 'failing', failing: 1, pending: 1, success: 1, jobs }, true)).toBe('failing');
        });

        it('toggles in the editor, and says so there', () => {
            const widget = new GitCiStatusWidget(createDeps());
            const plain: WidgetItem = { id: 'ci', type: 'git-ci-status', metadata: { hide: 'no-git' } };
            const named = widget.handleEditorAction('toggle-jobs', plain);

            expect(named?.metadata).toEqual({ hide: 'no-git', jobs: 'names' });
            expect(named && widget.getEditorDisplay(named).modifierText).toBe('(job names)');
            expect(named && widget.handleEditorAction('toggle-jobs', named)?.metadata).toEqual({ hide: 'no-git' });
            expect(widget.getEditorDisplay(plain).modifierText).toBeUndefined();
            expect(widget.handleEditorAction('other', plain)).toBeNull();
        });
    });

    describe('part colors', () => {
        const colored = { ...DEFAULT_SETTINGS, colorLevel: 3 as const };
        const checks: GitCiChecks = { state: 'failing', failing: 1, pending: 2, success: 3 };
        const renderWith = (item: WidgetItem, settings: Settings = colored) => (
            new GitCiStatusWidget(createDeps({ getCachedGitCiChecks: () => checks }))
                .render(item, { data: { cwd: '/tmp/repo' } }, settings)
        );
        const base: WidgetItem = { id: 'ci', type: 'git-ci-status' };

        const hexes: WidgetItem = { ...base, metadata: { 'color.failing': 'hex:110000', 'color.pending': 'hex:001100', 'color.passing': 'hex:000011' } };

        it('defaults failing to red, pending to yellow and passing to green', () => {
            expect(Object.values(CI_PARTS).map(part => [part.key, part.defaultColor]))
                .toEqual([['failing', 'red'], ['pending', 'yellow'], ['passing', 'green']]);
        });

        it('colors each state\'s mark and count in its own color', () => {
            expect(renderWith(hexes)).toBe('\x1b[38;2;17;0;0m✗1\x1b[39m \x1b[38;2;0;17;0m●2\x1b[39m \x1b[38;2;0;0;17m✓3\x1b[39m');
        });

        it('colors each job name by its state', () => {
            const jobs: GitCiJob[] = [{ name: 'Build', state: 'failing' }, { name: 'Lint', state: 'passing' }];
            const widget = new GitCiStatusWidget(createDeps({ getCachedGitCiChecks: () => ({ ...checks, jobs }) }));
            expect(widget.render({ ...hexes, metadata: { ...hexes.metadata, jobs: 'names' } }, { data: { cwd: '/tmp/repo' } }, colored))
                .toBe('\x1b[38;2;17;0;0m✗Build\x1b[39m \x1b[38;2;0;0;17m✓Lint\x1b[39m');
        });

        it('takes a chosen color, and the widget color for a part set to it', () => {
            const item: WidgetItem = { ...base, metadata: { ...hexes.metadata, 'color.passing': 'widget' } };
            expect(renderWith(item)).toBe('\x1b[38;2;17;0;0m✗1\x1b[39m \x1b[38;2;0;17;0m●2\x1b[39m ✓3');
        });

        it('draws plain text with part colors off, at No Color, and for the raw value', () => {
            const off = new GitCiStatusWidget(createDeps()).handleEditorAction('edit-part-colors', base);
            expect(off).toBeNull();
            expect(renderWith({ ...hexes, metadata: { ...hexes.metadata, partColors: 'off' } })).toBe('✗1 ●2 ✓3');
            expect(renderWith(hexes, { ...DEFAULT_SETTINGS, colorLevel: 0 })).toBe('✗1 ●2 ✓3');
            expect(renderWith({ ...hexes, rawValue: true })).toBe('failing');
        });

        it('colors only its runs while part colors are on, and says when they are off', () => {
            const widget = new GitCiStatusWidget(createDeps());
            expect(widget.colorsOnlyItsRuns(base)).toBe(true);
            expect(widget.colorsOnlyItsRuns({ ...base, metadata: { partColors: 'off' } })).toBe(false);
            expect(widget.getEditorDisplay({ ...base, metadata: { partColors: 'off' } }).modifierText).toBe('(no part colors)');
        });
    });
});
