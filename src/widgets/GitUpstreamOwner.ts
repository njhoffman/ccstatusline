import type { RemoteInfo } from '../utils/git-remote';

import { GitRemoteWidgetBase } from './shared/git-remote-widget-base';

export class GitUpstreamOwnerWidget extends GitRemoteWidgetBase {
    protected readonly remote = 'upstream';
    protected readonly previewText = 'upstream-owner';
    protected readonly previewUrl = 'https://github.com/upstream-owner/repo';

    getDefaultColor(): string { return 'magenta'; }
    getDescription(): string { return 'Shows the upstream remote owner/organization'; }
    getDetails(): string { return 'The owner or organization of the upstream remote, or without one of the remote the current branch tracks. Shows (no upstream) when there is neither and (no git) outside a repository; l makes it a link to the repository\'s web page.'; }
    getDisplayName(): string { return 'Git Upstream Owner'; }

    protected formatRemote(remote: RemoteInfo): string {
        return remote.owner;
    }
}
