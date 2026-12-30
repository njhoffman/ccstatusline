import { GitStatusFlagWidget } from './shared/git-status-widget';

export class GitUnstagedWidget extends GitStatusFlagWidget {
    protected readonly flag = 'unstaged';
    protected readonly defaultSymbol = '*';

    getDefaultColor(): string { return 'yellow'; }
    getDescription(): string { return 'Shows * when there are unstaged changes'; }
    getDetails(): string { return '* while tracked files have changes not yet staged, nothing otherwise; raw value shows true. g changes the glyph. Shows (no git) outside a repository.'; }
    getDisplayName(): string { return 'Git Unstaged'; }
}
