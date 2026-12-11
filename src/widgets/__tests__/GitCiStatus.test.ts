import {
    describe,
    expect,
    it,
    vi
} from 'vitest';

import type { RenderContext } from '../../types/RenderContext';
import { DEFAULT_SETTINGS } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import type {
    GitCiChecks,
    GitCiJob,
    GitCiState
} from '../../utils/git-review-cache';
import {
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
});
