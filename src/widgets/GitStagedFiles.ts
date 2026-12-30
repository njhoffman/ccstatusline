import { GitFileCountWidget } from './shared/git-count-widget';

export class GitStagedFilesWidget extends GitFileCountWidget {
    protected readonly field = 'staged';
    protected readonly label = 'S:';
    protected readonly zeroLabel = 'when the staged file count is zero';
    protected readonly previewCounts = 3;

    getDefaultColor(): string { return 'green'; }
    getDescription(): string { return 'Shows count of staged files'; }
    getDetails(): string { return 'How many files have changes staged for the next commit, as S:3. It counts the whole repository, as git status does. Shows (no git) outside a repository and nothing when git status fails; the zero state can hide it while nothing is staged.'; }
    getDisplayName(): string { return 'Git Staged Files'; }
}
