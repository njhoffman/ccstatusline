import type { RemoteInfo } from '../utils/git-remote';

import { GitRemoteWidgetBase } from './shared/git-remote-widget-base';

export class GitOriginRepoWidget extends GitRemoteWidgetBase {
    protected readonly remote = 'origin';
    protected readonly previewText = 'repo';
    protected readonly previewUrl = 'https://github.com/owner/repo';

    getDefaultColor(): string { return 'cyan'; }
    getDescription(): string { return 'Shows the origin remote repository name'; }
    getDetails(): string { return 'The repository name of the origin remote, read from its URL. Shows (no remote) without an origin and (no git) outside a repository; l makes it a link to the repository\'s web page.'; }
    getDisplayName(): string { return 'Git Origin Repo'; }

    protected formatRemote(remote: RemoteInfo): string {
        return remote.repo;
    }
}
