import type { RemoteInfo } from '../utils/git-remote';

import { GitRemoteWidgetBase } from './shared/git-remote-widget-base';

export class GitUpstreamOwnerRepoWidget extends GitRemoteWidgetBase {
    protected readonly remote = 'upstream';
    protected readonly previewText = 'upstream-owner/upstream-repo';
    protected readonly previewUrl = 'https://github.com/upstream-owner/upstream-repo';

    getDefaultColor(): string { return 'magenta'; }
    getDescription(): string { return 'Shows the upstream remote as owner/repo'; }
    getDetails(): string { return 'The upstream remote as owner/repo, or without one the remote the current branch tracks. Shows (no upstream) when there is neither and (no git) outside a repository; l makes it a link to the repository\'s web page.'; }
    getDisplayName(): string { return 'Git Upstream Owner/Repo'; }

    protected formatRemote(remote: RemoteInfo): string {
        return `${remote.owner}/${remote.repo}`;
    }
}
