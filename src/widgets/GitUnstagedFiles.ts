import { GitFileCountWidget } from './shared/git-count-widget';

export class GitUnstagedFilesWidget extends GitFileCountWidget {
    protected readonly field = 'unstaged';
    protected readonly label = 'M:';
    protected readonly zeroLabel = 'when the unstaged file count is zero';
    protected readonly previewCounts = 2;

    getDefaultColor(): string { return 'yellow'; }
    getDescription(): string { return 'Shows count of unstaged files'; }
    getDetails(): string { return 'How many tracked files have changes not yet staged, as M:2. It counts the whole repository, as git status does. Shows (no git) outside a repository and nothing when git status fails; the zero state can hide it while there are none.'; }
    getDisplayName(): string { return 'Git Unstaged Files'; }
}
