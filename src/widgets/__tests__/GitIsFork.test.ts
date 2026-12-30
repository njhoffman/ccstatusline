import { execFileSync } from 'child_process';
import {
    beforeEach,
    describe,
    expect,
    it,
    vi
} from 'vitest';

import type { RenderContext } from '../../types/RenderContext';
import { DEFAULT_SETTINGS } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import { mockExecutableResolution } from '../../utils/__tests__/executable-path-test-helpers';
import { gitCommandOf } from '../../utils/__tests__/git-test-helpers';
import { clearGitCache } from '../../utils/git';
import { GitIsForkWidget } from '../GitIsFork';

vi.mock('child_process', () => ({
    execSync: vi.fn(),
    execFileSync: vi.fn(),
    spawnSync: vi.fn()
}));

const mockExecFileSync = execFileSync as unknown as { mockImplementation: (impl: (command: string, args: string[]) => string) => void };

// Answers git like a repository with these remotes would; with none given, like
// a directory outside any repository
function useRepo(remotes: Record<string, string> | null): void {
    mockExecFileSync.mockImplementation((_command, args) => {
        const command = gitCommandOf(args);
        if (remotes === null) {
            throw new Error('fatal: not a git repository');
        }
        if (command === 'rev-parse --is-inside-work-tree') {
            return 'true\n';
        }
        const match = /^remote get-url -- (\S+)$/.exec(command);
        const url = match?.[1] ? remotes[match[1]] : undefined;
        if (url === undefined) {
            throw new Error('fatal: no such remote');
        }
        return `${url}\n`;
    });
}

const FORK = { origin: 'git@github.com:axisrow/ccstatusline.git', upstream: 'git@github.com:sirmalloc/ccstatusline.git' };
const CLONE = { origin: 'git@github.com:axisrow/ccstatusline.git' };

function render(options: {
    character?: string;
    rawValue?: boolean;
    isPreview?: boolean;
    hide?: string;
} = {}) {
    const widget = new GitIsForkWidget();
    const context: RenderContext = { isPreview: options.isPreview };
    const item: WidgetItem = {
        id: 'git-is-fork',
        type: 'git-is-fork',
        character: options.character,
        rawValue: options.rawValue,
        metadata: options.hide === undefined ? undefined : { hide: options.hide }
    };

    return widget.render(item, context, DEFAULT_SETTINGS);
}

mockExecutableResolution();

describe('GitIsForkWidget', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        clearGitCache();
    });

    it('renders the default glyph in preview and raw true', () => {
        expect(render({ isPreview: true })).toBe('⑂');
        expect(render({ isPreview: true, rawValue: true })).toBe('true');
    });

    it('renders the glyph when origin and upstream diverge', () => {
        useRepo(FORK);
        expect(render()).toBe('⑂');

        clearGitCache();
        expect(render({ rawValue: true })).toBe('true');
    });

    it('hides outside a fork by default, and shows (no fork) with the not-fork state off', () => {
        useRepo(CLONE);
        expect(render()).toBeNull();

        clearGitCache();
        expect(render({ rawValue: true })).toBeNull();

        clearGitCache();
        expect(render({ hide: '' })).toBe('(no fork)');

        clearGitCache();
        expect(render({ hide: '', rawValue: true })).toBe('false');

        clearGitCache();
        expect(render({ hide: 'no-git,not-fork' })).toBeNull();
    });

    it('renders (no git) outside a repository, hidden by no-git but not by not-fork', () => {
        useRepo(null);
        expect(render()).toBe('(no git)');
        expect(render({ rawValue: true })).toBe('(no git)');
        expect(render({ hide: 'no-git' })).toBeNull();
        expect(render({ hide: 'not-fork' })).toBe('(no git)');
    });

    it('offers no-git and not-fork as hideable states, not-fork on by default', () => {
        expect(new GitIsForkWidget().getHideableStates().map(state => [state.key, state.defaultEnabled ?? false])).toEqual([['no-git', false], ['not-fork', true]]);
    });

    it('honors a glyph override', () => {
        useRepo(FORK);
        expect(render({ character: 'Ψ' })).toBe('Ψ');
    });
});
