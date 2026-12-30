import { GitFileCountWidget } from './shared/git-count-widget';

export class GitUntrackedFilesWidget extends GitFileCountWidget {
    protected readonly field = 'untracked';
    protected readonly label = '?:';
    protected readonly zeroLabel = 'when the untracked file count is zero';
    protected readonly previewCounts = 1;

    getDefaultColor(): string { return 'red'; }
    getDescription(): string { return 'Shows count of untracked files'; }
    getDetails(): string { return 'How many files git does not track yet, as ?:1, counting each file inside a new directory. It shows 0 under status.showUntrackedFiles = no, as git status lists none there. Shows (no git) outside a repository and nothing when git fails; the zero state can hide it while there are none.'; }
    getDisplayName(): string { return 'Git Untracked Files'; }
}
