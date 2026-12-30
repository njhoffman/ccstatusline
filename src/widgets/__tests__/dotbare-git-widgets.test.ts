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
import * as dotbareGit from '../../utils/dotbare-git';
import * as git from '../../utils/git';
import { GitAheadBehindWidget } from '../GitAheadBehind';
import { GitBranchWidget } from '../GitBranch';

// Git Branch and Git Ahead/Behind in a directory dotbare tracks: the dotbare
// repository's answers, in the dotbare part's color

const CONTEXT: RenderContext = { data: { cwd: '/home/me/.config/i3' } };
const TRUECOLOR = { ...DEFAULT_SETTINGS, colorLevel: 3 as const };
const YELLOW = 'hex:aabb00';
const CODE = '\x1b[38;2;170;187;0m';

function inDotbare(): void {
    vi.spyOn(git, 'isInsideGitWorkTree').mockReturnValue(false);
    vi.spyOn(dotbareGit, 'isInDotbareDir').mockReturnValue(true);
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe('Git Branch in a dotbare directory', () => {
    const item: WidgetItem = { id: 'b', type: 'git-branch', metadata: { 'color.dotbare': YELLOW } };

    it('shows the dotbare branch in the dotbare color', () => {
        inDotbare();
        vi.spyOn(dotbareGit, 'getDotbareBranch').mockReturnValue('master');
        expect(new GitBranchWidget().render(item, CONTEXT, TRUECOLOR)).toBe(`${CODE}⎇ master\x1b[39m`);
    });

    it('fish-abbreviates and cuts it like a repo branch, but not a detached commit', () => {
        inDotbare();
        const branch = vi.spyOn(dotbareGit, 'getDotbareBranch').mockReturnValue('feature/dots');
        const fish = { ...item, metadata: { ...item.metadata, fishStyle: 'true' } };
        expect(new GitBranchWidget().render(fish, CONTEXT, TRUECOLOR)).toBe(`${CODE}⎇ f/dots\x1b[39m`);
        branch.mockReturnValue('(abc1234)');
        expect(new GitBranchWidget().render(fish, CONTEXT, TRUECOLOR)).toBe(`${CODE}⎇ (abc1234)\x1b[39m`);
    });

    it('reads a Git Root Dir style dotbareColor, and stays plain at No Color or under an override', () => {
        inDotbare();
        vi.spyOn(dotbareGit, 'getDotbareBranch').mockReturnValue('master');
        const legacy: WidgetItem = { id: 'b', type: 'git-branch', metadata: { dotbareColor: YELLOW } };
        expect(new GitBranchWidget().render(legacy, CONTEXT, TRUECOLOR)).toBe(`${CODE}⎇ master\x1b[39m`);
        expect(new GitBranchWidget().render(item, CONTEXT, { ...TRUECOLOR, colorLevel: 0 })).toBe('⎇ master');
        expect(new GitBranchWidget().render(item, CONTEXT, { ...TRUECOLOR, overrideForegroundColor: 'red' })).toBe('⎇ master');
    });

    it('says no git outside both a repo and a dotbare directory', () => {
        vi.spyOn(git, 'isInsideGitWorkTree').mockReturnValue(false);
        vi.spyOn(dotbareGit, 'isInDotbareDir').mockReturnValue(false);
        expect(new GitBranchWidget().render(item, CONTEXT, TRUECOLOR)).toBe('⎇ (no git)');
    });

    it('offers p for the dotbare color', () => {
        expect(new GitBranchWidget().getCustomKeybinds().map(bind => bind.key)).toContain('p');
    });
});

describe('Git Ahead/Behind in a dotbare directory', () => {
    const item: WidgetItem = { id: 'a', type: 'git-ahead-behind', metadata: { 'color.dotbare': YELLOW } };

    it('counts the dotbare repository against its upstream, in the dotbare color', () => {
        inDotbare();
        vi.spyOn(dotbareGit, 'getDotbareAheadBehind').mockReturnValue({ ahead: 2, behind: 1 });
        expect(new GitAheadBehindWidget().render(item, CONTEXT, TRUECOLOR)).toBe(`${CODE}↑2↓1\x1b[39m`);
        expect(new GitAheadBehindWidget().getNumericValue(CONTEXT, item)).toBe(3);
    });

    it('hides when even, and says no upstream without one', () => {
        inDotbare();
        const counts = vi.spyOn(dotbareGit, 'getDotbareAheadBehind').mockReturnValue({ ahead: 0, behind: 0 });
        expect(new GitAheadBehindWidget().render(item, CONTEXT, TRUECOLOR)).toBeNull();
        counts.mockReturnValue(null);
        expect(new GitAheadBehindWidget().render(item, CONTEXT, TRUECOLOR)).toBe('(no upstream)');
    });

    it('offers p beside the symbols', () => {
        expect(new GitAheadBehindWidget().getCustomKeybinds().map(bind => bind.key)).toEqual(['g', 'p']);
    });
});
