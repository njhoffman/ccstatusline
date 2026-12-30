import { GitStatusFlagWidget } from './shared/git-status-widget';

export class GitStagedWidget extends GitStatusFlagWidget {
    protected readonly flag = 'staged';
    protected readonly defaultSymbol = '+';

    getDefaultColor(): string { return 'green'; }
    getDescription(): string { return 'Shows + when there are staged changes'; }
    getDetails(): string { return '+ while anything is staged for the next commit, nothing otherwise; raw value shows true. g changes the glyph. Shows (no git) outside a repository.'; }
    getDisplayName(): string { return 'Git Staged'; }
}
