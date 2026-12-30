import { GitStatusFlagWidget } from './shared/git-status-widget';

export class GitUntrackedWidget extends GitStatusFlagWidget {
    protected readonly flag = 'untracked';
    protected readonly defaultSymbol = '?';

    getDefaultColor(): string { return 'red'; }
    getDescription(): string { return 'Shows ? when there are untracked files'; }
    getDetails(): string { return '? while there are files git does not track yet, nothing otherwise; raw value shows true. g changes the glyph. Shows (no git) outside a repository.'; }
    getDisplayName(): string { return 'Git Untracked'; }
}
