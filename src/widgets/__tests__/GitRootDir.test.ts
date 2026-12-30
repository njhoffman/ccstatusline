import chalk from 'chalk';
import { execFileSync } from 'node:child_process';
import {
    afterEach,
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
import { expectGitExecOptions } from '../../utils/__tests__/git-test-helpers';
import { updateColorMap } from '../../utils/colors';
import * as dotbare from '../../utils/dotbare';
import { clearGitCache } from '../../utils/git';
import { GIT_HARDENING_ARGS } from '../../utils/git-hardening';
import {
    buildIdeFileUrl,
    renderOsc8Link
} from '../../utils/hyperlink';
import * as subproject from '../../utils/subproject';
import {
    GitRootDirWidget,
    getSubprojectFormat
} from '../GitRootDir';

vi.mock('node:child_process', () => ({
    execSync: vi.fn(),
    execFileSync: vi.fn(),
    spawnSync: vi.fn()
}));

const mockExecFileSync = execFileSync as unknown as {
    mock: { calls: unknown[][] };
    mockImplementation: (impl: () => never) => void;
    mockReturnValue: (value: string) => void;
    mockReturnValueOnce: (value: string) => void;
};

function render(options: { cwd?: string; hideNoGit?: boolean; isPreview?: boolean; maxWidth?: number } = {}) {
    const widget = new GitRootDirWidget();
    const context: RenderContext = {
        isPreview: options.isPreview,
        data: options.cwd ? { cwd: options.cwd } : undefined
    };
    const item: WidgetItem = {
        id: 'git-root-dir',
        type: 'git-root-dir',
        maxWidth: options.maxWidth,
        metadata: options.hideNoGit ? { hide: 'no-git' } : undefined
    };

    return widget.render(item, context, DEFAULT_SETTINGS);
}

mockExecutableResolution();

describe('GitRootDirWidget', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        clearGitCache();
    });

    it('should render preview', () => {
        expect(render({ isPreview: true })).toBe('my-repo');
    });

    // A sample long enough for the limit to show, cut the way a real name is
    it('should apply the max width to the preview', () => {
        expect(render({ isPreview: true, maxWidth: 10 })).toBe('my-long...');
    });

    it('should render preview for vscode IDE links', () => {
        const widget = new GitRootDirWidget();

        expect(widget.render({
            id: 'git-root-dir',
            type: 'git-root-dir',
            metadata: { linkToIDE: 'vscode' }
        }, { isPreview: true }, DEFAULT_SETTINGS)).toBe(renderOsc8Link(
            buildIdeFileUrl('/Users/example/my-repo', 'vscode'),
            'my-repo'
        ));
    });

    it('should render root directory name', () => {
        mockExecFileSync.mockReturnValueOnce('true\n');
        mockExecFileSync.mockReturnValueOnce('/some/path/my-repo');

        expect(render({ cwd: '/tmp/worktree' })).toBe('my-repo');
        expect(mockExecFileSync.mock.calls[0]?.[0]).toBe('git');
        expect(mockExecFileSync.mock.calls[0]?.[1]).toEqual([...GIT_HARDENING_ARGS, 'rev-parse', '--is-inside-work-tree']);
        expectGitExecOptions(mockExecFileSync.mock.calls[0]?.[2], '/tmp/worktree');
        expect(mockExecFileSync.mock.calls[1]?.[0]).toBe('git');
        expect(mockExecFileSync.mock.calls[1]?.[1]).toEqual([...GIT_HARDENING_ARGS, 'rev-parse', '--show-toplevel']);
        expectGitExecOptions(mockExecFileSync.mock.calls[1]?.[2], '/tmp/worktree');
    });

    it('should handle trailing separators', () => {
        mockExecFileSync.mockReturnValueOnce('true\n');
        mockExecFileSync.mockReturnValueOnce('/some/path/my-repo/');

        expect(render()).toBe('my-repo');
    });

    it('should render unix root path without returning empty output', () => {
        mockExecFileSync.mockReturnValueOnce('true\n');
        mockExecFileSync.mockReturnValueOnce('/');

        expect(render()).toBe('/');
    });

    it('should render windows drive root without returning empty output', () => {
        mockExecFileSync.mockReturnValueOnce('true\n');
        mockExecFileSync.mockReturnValueOnce('C:/');

        expect(render()).toBe('C:');
    });

    it('should handle trailing windows separators', () => {
        mockExecFileSync.mockReturnValueOnce('true\n');
        mockExecFileSync.mockReturnValueOnce('C:\\Work\\my-repo\\/');

        expect(render()).toBe('my-repo');
    });

    it('should render a path of only separators unchanged', () => {
        mockExecFileSync.mockReturnValueOnce('true\n');
        mockExecFileSync.mockReturnValueOnce('//');

        expect(render()).toBe('//');
    });

    it('should render encoded vscode IDE links for repository roots', () => {
        const widget = new GitRootDirWidget();
        mockExecFileSync.mockReturnValueOnce('true\n');
        mockExecFileSync.mockReturnValueOnce('C:/Work/my repo#1');

        expect(widget.render({
            id: 'git-root-dir',
            type: 'git-root-dir',
            metadata: { linkToIDE: 'vscode' }
        }, {}, DEFAULT_SETTINGS)).toBe(renderOsc8Link(
            buildIdeFileUrl('C:/Work/my repo#1', 'vscode'),
            'my repo#1'
        ));
    });

    it('should render Zed IDE links for repository roots', () => {
        const widget = new GitRootDirWidget();
        mockExecFileSync.mockReturnValueOnce('true\n');
        mockExecFileSync.mockReturnValueOnce('/Users/me/my repo#1');

        expect(widget.render({
            id: 'git-root-dir',
            type: 'git-root-dir',
            metadata: { linkToIDE: 'zed' }
        }, {}, DEFAULT_SETTINGS)).toBe(renderOsc8Link(
            buildIdeFileUrl('/Users/me/my repo#1', 'zed'),
            'my repo#1'
        ));
    });

    it('should continue honoring legacy cursor link metadata', () => {
        const widget = new GitRootDirWidget();
        mockExecFileSync.mockReturnValueOnce('true\n');
        mockExecFileSync.mockReturnValueOnce('/some/path/my repo#1');

        expect(widget.render({
            id: 'git-root-dir',
            type: 'git-root-dir',
            metadata: { linkToCursor: 'true' }
        }, {}, DEFAULT_SETTINGS)).toBe(renderOsc8Link(
            buildIdeFileUrl('/some/path/my repo#1', 'cursor'),
            'my repo#1'
        ));
    });

    it('should render no git when probe returns false', () => {
        mockExecFileSync.mockReturnValue('false\n');

        expect(render()).toBe('(no git)');
    });

    it('should render no git when command fails', () => {
        mockExecFileSync.mockImplementation(() => { throw new Error('No git'); });

        expect(render()).toBe('(no git)');
    });

    it('should hide no git when configured', () => {
        mockExecFileSync.mockImplementation(() => { throw new Error('No git'); });

        expect(render({ hideNoGit: true })).toBeNull();
    });

    it('should cycle IDE link modes in the editor', () => {
        const widget = new GitRootDirWidget();
        const base: WidgetItem = { id: 'git-root-dir', type: 'git-root-dir' };

        const vscode = widget.handleEditorAction('toggle-link', base);
        const cursor = widget.handleEditorAction('toggle-link', vscode ?? base);
        const zed = widget.handleEditorAction('toggle-link', cursor ?? base);
        const cleared = widget.handleEditorAction('toggle-link', zed ?? base);

        expect(vscode?.metadata?.linkToIDE).toBe('vscode');
        expect(cursor?.metadata?.linkToIDE).toBe('cursor');
        expect(zed?.metadata?.linkToIDE).toBe('zed');
        expect(cleared?.metadata?.linkToIDE).toBeUndefined();
    });

    it('should migrate legacy cursor metadata to the next IDE link mode', () => {
        const widget = new GitRootDirWidget();
        const updated = widget.handleEditorAction('toggle-link', {
            id: 'git-root-dir',
            type: 'git-root-dir',
            metadata: { linkToCursor: 'true' }
        });

        expect(updated?.metadata?.linkToCursor).toBeUndefined();
        expect(updated?.metadata?.linkToIDE).toBe('zed');
    });

    it('should show IDE link modifier text in the editor display', () => {
        const widget = new GitRootDirWidget();
        const display = widget.getEditorDisplay({
            id: 'git-root-dir',
            type: 'git-root-dir',
            metadata: { linkToIDE: 'cursor' }
        });

        expect(display.modifierText).toBe('(link-cursor)');
    });

    it('should show the Zed IDE link modifier text in the editor display', () => {
        const widget = new GitRootDirWidget();
        const display = widget.getEditorDisplay({
            id: 'git-root-dir',
            type: 'git-root-dir',
            metadata: { linkToIDE: 'zed' }
        });

        expect(display.modifierText).toBe('(link-zed)');
    });

    it('should expose IDE link keybind', () => {
        const widget = new GitRootDirWidget();

        expect(widget.getCustomKeybinds()).toContainEqual({
            key: 'l',
            label: '(l)ink to IDE',
            action: 'toggle-link'
        });
    });

    it('should disable raw value support', () => {
        const widget = new GitRootDirWidget();

        expect(widget.supportsRawValue()).toBe(false);
    });

    describe('max width', () => {
        const widget = new GitRootDirWidget();

        it.each([
            { name: 'should truncate the directory name to the configured width', maxWidth: 10, expected: 'my-very...' },
            { name: 'should leave the directory name untouched when it fits', maxWidth: 100, expected: 'my-very-long-repo-name' }
        ])('$name', ({ maxWidth, expected }) => {
            mockExecFileSync.mockReturnValueOnce('true\n');
            mockExecFileSync.mockReturnValueOnce('/some/path/my-very-long-repo-name');

            expect(render({ maxWidth })).toBe(expected);
        });

        it('should truncate the visible IDE link label but keep the full link target', () => {
            mockExecFileSync.mockReturnValueOnce('true\n');
            mockExecFileSync.mockReturnValueOnce('/some/path/my-very-long-repo-name');

            expect(widget.render({
                id: 'git-root-dir',
                type: 'git-root-dir',
                maxWidth: 10,
                metadata: { linkToIDE: 'vscode' }
            }, {}, DEFAULT_SETTINGS)).toBe(renderOsc8Link(
                buildIdeFileUrl('/some/path/my-very-long-repo-name', 'vscode'),
                'my-very...'
            ));
        });

        it('should show the max-width modifier in the editor display', () => {
            expect(widget.getEditorDisplay({ id: 'git-root-dir', type: 'git-root-dir', maxWidth: 12 }).modifierText)
                .toBe('(max:12)');
        });

        it('should expose the width keybind', () => {
            expect(widget.getCustomKeybinds()).toContainEqual({
                key: 'w',
                label: '(w)idth',
                action: 'edit-max-width'
            });
        });

        it('should open the width editor for the width action', () => {
            expect(widget.renderEditor({
                widget: { id: 'git-root-dir', type: 'git-root-dir' },
                onComplete: vi.fn(),
                onCancel: vi.fn(),
                action: 'edit-max-width'
            })).not.toBeNull();
        });
    });
    describe('subproject', () => {
        const inRepo = () => {
            mockExecFileSync.mockReturnValueOnce('true\n');
            mockExecFileSync.mockReturnValueOnce('/home/me/.shell');
        };
        const renderWith = (metadata?: Record<string, string>, maxWidth?: number) => new GitRootDirWidget().render(
            { id: 'git-root-dir', type: 'git-root-dir', metadata, maxWidth },
            { data: { cwd: '/home/me/.shell/todo-progress/src' } },
            DEFAULT_SETTINGS
        );

        it('names the nearest directory with its own CLAUDE.md in parentheses', () => {
            inRepo();
            const lookup = vi.spyOn(subproject, 'findSubprojectDir').mockReturnValue('/home/me/.shell/todo-progress');
            try {
                expect(renderWith()).toBe('.shell (todo-progress)');
                expect(lookup).toHaveBeenCalledWith('/home/me/.shell/todo-progress/src', '/home/me/.shell');
            } finally {
                lookup.mockRestore();
            }
        });

        it('shows the root alone when there is none', () => {
            inRepo();
            const lookup = vi.spyOn(subproject, 'findSubprojectDir').mockReturnValue(null);
            try {
                expect(renderWith()).toBe('.shell');
            } finally {
                lookup.mockRestore();
            }
        });

        it('shows the subfolder alone in the only format', () => {
            inRepo();
            const lookup = vi.spyOn(subproject, 'findSubprojectDir').mockReturnValue('/home/me/.shell/todo-progress');
            try {
                expect(renderWith({ subproject: 'only' })).toBe('todo-progress');
            } finally {
                lookup.mockRestore();
            }
        });

        it('colors the root and the subfolder as parts, back to the widget color after each', () => {
            inRepo();
            const lookup = vi.spyOn(subproject, 'findSubprojectDir').mockReturnValue('/home/me/.shell/todo-progress');
            try {
                const output = new GitRootDirWidget().render(
                    { id: 'git-root-dir', type: 'git-root-dir', metadata: { 'color.root': 'hex:112233', 'color.subproject': 'hex:445566' } },
                    { data: { cwd: '/home/me/.shell/todo-progress/src' } },
                    { ...DEFAULT_SETTINGS, colorLevel: 3 }
                );
                expect(output).toBe('\x1b[38;2;17;34;51m.shell\x1b[39m (\x1b[38;2;68;85;102mtodo-progress\x1b[39m)');
                expect(new GitRootDirWidget().colorsOnlyItsRuns({ id: 'r', type: 'git-root-dir' })).toBe(true);
                expect(new GitRootDirWidget().colorsOnlyItsRuns({ id: 'r', type: 'git-root-dir', metadata: { partColors: 'off' } })).toBe(false);
            } finally {
                lookup.mockRestore();
            }
        });

        it('cuts the whole text before coloring it', () => {
            inRepo();
            const lookup = vi.spyOn(subproject, 'findSubprojectDir').mockReturnValue('/home/me/.shell/todo-progress');
            try {
                const output = new GitRootDirWidget().render(
                    { id: 'git-root-dir', type: 'git-root-dir', maxWidth: 10, metadata: { 'color.root': 'hex:112233' } },
                    { data: { cwd: '/home/me/.shell/todo-progress/src' } },
                    { ...DEFAULT_SETTINGS, colorLevel: 3 }
                );
                expect(output).toBe('\x1b[38;2;17;34;51m.shell ...\x1b[39m');
            } finally {
                lookup.mockRestore();
            }
        });

        it('can be turned off, without looking', () => {
            inRepo();
            const lookup = vi.spyOn(subproject, 'findSubprojectDir').mockReturnValue('/home/me/.shell/todo-progress');
            try {
                expect(renderWith({ hideSubproject: 'true' })).toBe('.shell');
                expect(lookup).not.toHaveBeenCalled();
            } finally {
                lookup.mockRestore();
            }
        });

        it('cuts the whole text to the maximum width', () => {
            inRepo();
            const lookup = vi.spyOn(subproject, 'findSubprojectDir').mockReturnValue('/home/me/.shell/todo-progress');
            try {
                expect(renderWith(undefined, 12)).toBe('.shell (t...');
            } finally {
                lookup.mockRestore();
            }
        });

        it('cycles with (s) from root (sub) to sub alone to off, and shows the modifier', () => {
            const widget = new GitRootDirWidget();
            const base: WidgetItem = { id: 'git-root-dir', type: 'git-root-dir', metadata: { linkToIDE: 'zed' } };

            expect(widget.getCustomKeybinds().find(bind => bind.key === 's')?.action).toBe('toggle-subproject');
            const only = widget.handleEditorAction('toggle-subproject', base) ?? base;
            expect(only.metadata).toEqual({ linkToIDE: 'zed', subproject: 'only' });
            expect(widget.getEditorDisplay(only).modifierText).toContain('subproject only');
            const off = widget.handleEditorAction('toggle-subproject', only) ?? base;
            expect(off.metadata).toEqual({ linkToIDE: 'zed', subproject: 'off' });
            expect(widget.getEditorDisplay(off).modifierText).toContain('no subproject');
            expect(widget.handleEditorAction('toggle-subproject', off)?.metadata).toEqual({ linkToIDE: 'zed' });
            // The pre-2.26 off steps on to the default
            const legacy: WidgetItem = { id: 'r', type: 'git-root-dir', metadata: { hideSubproject: 'true' } };
            expect(getSubprojectFormat(legacy)).toBe('off');
            expect(widget.handleEditorAction('toggle-subproject', legacy)?.metadata).toBeUndefined();
        });
    });

    describe('in a directory tracked by dotbare', () => {
        const originalChalkLevel = chalk.level;

        // Set by the real entry point, and needed for color codes
        beforeEach(() => {
            chalk.level = 2;
            updateColorMap();
        });

        afterEach(() => {
            chalk.level = originalChalkLevel;
            updateColorMap();
        });

        const notInGit = () => {
            mockExecFileSync.mockImplementation(() => { throw new Error('not a git repository'); });
        };
        const renderItem = (item: Partial<WidgetItem> = {}, settings = DEFAULT_SETTINGS) => new GitRootDirWidget().render(
            { id: 'git-root-dir', type: 'git-root-dir', ...item },
            { data: { cwd: '/home/me/.config/tmux' } },
            settings
        );
        const plain = (text: string | null) => (text ?? '').replace(/\x1b\[[0-9;]*m/g, '');

        it('shows the project name in its own color instead of no git', () => {
            notInGit();
            const lookup = vi.spyOn(dotbare, 'findDotbareRootCached').mockReturnValue('/home/me/.config/tmux');
            try {
                const output = renderItem();

                expect(plain(output)).toBe('tmux');
                expect(output).not.toBe('tmux');
                expect(output?.endsWith('\x1b[39m')).toBe(true);
            } finally {
                lookup.mockRestore();
            }
        });

        it('takes the color from the item', () => {
            notInGit();
            const lookup = vi.spyOn(dotbare, 'findDotbareRootCached').mockReturnValue('/home/me/.config/tmux');
            try {
                const standard = renderItem();
                const custom = renderItem({ metadata: { dotbareColor: 'red' } });

                expect(plain(custom)).toBe('tmux');
                expect(custom).not.toBe(standard);
            } finally {
                lookup.mockRestore();
            }
        });

        it.each([
            ['color is off', { ...DEFAULT_SETTINGS, colorLevel: 0 as const }],
            ['a global foreground override is set', { ...DEFAULT_SETTINGS, overrideForegroundColor: 'red' }]
        ])('adds no color of its own when %s', (_name, settings) => {
            notInGit();
            const lookup = vi.spyOn(dotbare, 'findDotbareRootCached').mockReturnValue('/home/me/.config/tmux');
            try {
                expect(renderItem({}, settings)).toBe('tmux');
            } finally {
                lookup.mockRestore();
            }
        });

        it('names a subproject inside the dotbare project too, in the subfolder color', () => {
            notInGit();
            const lookup = vi.spyOn(dotbare, 'findDotbareRootCached').mockReturnValue('/home/me/.config');
            const sub = vi.spyOn(subproject, 'findSubprojectDir').mockReturnValue('/home/me/.config/tmux');
            try {
                const output = renderItem();

                expect(plain(output)).toBe('.config (tmux)');
                // The dotbare name and the subfolder each in their own color
                expect(output).toMatch(/^\x1b\[[0-9;]+m\.config\x1b\[39m \(\x1b\[[0-9;]+mtmux\x1b\[39m\)$/);
                expect(sub).toHaveBeenCalledWith('/home/me/.config/tmux', '/home/me/.config');
            } finally {
                lookup.mockRestore();
                sub.mockRestore();
            }
        });

        it('applies the max width and IDE link', () => {
            notInGit();
            const lookup = vi.spyOn(dotbare, 'findDotbareRootCached').mockReturnValue('/home/me/.config/long-config-name');
            try {
                const output = renderItem({ maxWidth: 7, metadata: { linkToIDE: 'vscode' } }, { ...DEFAULT_SETTINGS, colorLevel: 0 });

                expect(output).toBe(renderOsc8Link(buildIdeFileUrl('/home/me/.config/long-config-name', 'vscode'), 'long...'));
            } finally {
                lookup.mockRestore();
            }
        });

        it('still shows no git, or hides, when dotbare has nothing', () => {
            notInGit();
            const lookup = vi.spyOn(dotbare, 'findDotbareRootCached').mockReturnValue(null);
            try {
                expect(renderItem()).toBe('(no git)');
                expect(renderItem({ metadata: { hide: 'no-git' } })).toBeNull();
            } finally {
                lookup.mockRestore();
            }
        });

        it('leaves a real git repo alone, without looking for dotbare', () => {
            mockExecFileSync.mockReturnValueOnce('true\n');
            mockExecFileSync.mockReturnValueOnce('/some/path/my-repo');
            const lookup = vi.spyOn(dotbare, 'findDotbareRootCached');
            try {
                expect(renderItem()).toBe('my-repo');
                expect(lookup).not.toHaveBeenCalled();
            } finally {
                lookup.mockRestore();
            }
        });
    });
});
