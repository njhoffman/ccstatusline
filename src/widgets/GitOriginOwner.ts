import type { RemoteInfo } from '../utils/git-remote';

import { GitRemoteWidgetBase } from './shared/git-remote-widget-base';

export class GitOriginOwnerWidget extends GitRemoteWidgetBase {
    protected readonly remote = 'origin';
    protected readonly previewText = 'owner';
    protected readonly previewUrl = 'https://github.com/owner/repo';

    getDefaultColor(): string { return 'cyan'; }
    getDescription(): string { return 'Shows the origin remote owner/organization'; }
    getDetails(): string { return 'The owner or organization of the origin remote, read from its URL. Shows (no remote) without an origin and (no git) outside a repository; l makes it a link to the repository\'s web page.'; }
    getDisplayName(): string { return 'Git Origin Owner'; }

    protected formatRemote(remote: RemoteInfo): string {
        return remote.owner;
    }
}
