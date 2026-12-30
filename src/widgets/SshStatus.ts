import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    CustomKeybind,
    Widget,
    WidgetEditorDisplay,
    WidgetEditorProps,
    WidgetItem
} from '../types/Widget';
import {
    getSshConnection,
    type SshConnection
} from '../utils/ssh';

import {
    getFormat,
    getFormatKeybinds,
    getFormatModifierText,
    handleFormatAction,
    type FormatOptions
} from './shared/format-options';
import { isNerdFontEnabled } from './shared/metadata';
import {
    getSlotSymbol,
    getSymbolKeybind,
    joinSymbol,
    renderSymbolSlotsEditor,
    type SymbolSlot
} from './shared/symbol-override';

const KEY_EMOJI = '🔐';
const SSH_NERD_FONT = '\u{f1616}';

const ICON_SLOT: SymbolSlot = { id: 'character', label: 'SSH', defaultSymbol: SSH_NERD_FONT };

const FORMATS = ['icon', 'icon-host', 'host', 'user-host', 'client', 'word'] as const;
type SshFormat = typeof FORMATS[number];

const DEFAULT_FORMAT: SshFormat = 'icon';

const PREVIEW_CONNECTION: SshConnection = { clientIp: '192.0.2.10', host: 'devbox', user: 'user' };

function canUseNerdFont(item: WidgetItem): boolean {
    const format = getFormat(item, FORMAT_OPTIONS);
    return format === 'icon' || (format === 'icon-host' && !item.rawValue);
}

const FORMAT_OPTIONS: FormatOptions<SshFormat> = {
    formats: FORMATS,
    defaultFormat: DEFAULT_FORMAT,
    canUseNerdFont
};

function formatConnection(item: WidgetItem, connection: SshConnection): string {
    const format = getFormat(item, FORMAT_OPTIONS);
    const nerdFont = isNerdFontEnabled(item, FORMAT_OPTIONS);
    const icon = nerdFont ? getSlotSymbol(item, ICON_SLOT) : KEY_EMOJI;
    // The built-in glyph draws across two cells while reporting one
    const minimumIconWidth = nerdFont && icon === SSH_NERD_FONT ? 2 : 0;

    switch (format) {
        case 'icon':
            return icon;
        case 'icon-host':
            return item.rawValue ? connection.host : joinSymbol(icon, connection.host, minimumIconWidth);
        case 'host':
            return connection.host;
        case 'user-host':
            return connection.user.length > 0 ? `${connection.user}@${connection.host}` : connection.host;
        case 'client':
            // SSH_TTY alone names no client
            return connection.clientIp ?? 'ssh';
        case 'word':
            return 'ssh';
    }
}

export class SshStatusWidget implements Widget {
    getDefaultColor(): string { return 'magenta'; }
    getDescription(): string { return 'Shows when the session is reached over SSH (tmux sessions use the SSH_CONNECTION of the latest attach); hidden when local'; }
    getDetails(): string { return 'Shows that the session is reached over SSH, and nothing when it is local: an icon by default, or the icon and host, the host, user@host, the client\'s address or ssh (f). Inside tmux it uses the SSH_CONNECTION of the latest attach, so a session reattached over SSH shows it and one reattached locally stops.'; }
    getDisplayName(): string { return 'SSH Connection'; }
    getCategory(): string { return 'Environment'; }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return {
            displayText: this.getDisplayName(),
            modifierText: getFormatModifierText(item, FORMAT_OPTIONS)
        };
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        return handleFormatAction(action, item, FORMAT_OPTIONS);
    }

    render(item: WidgetItem, context: RenderContext, _settings: Settings): string | null {
        const connection = context.isPreview ? PREVIEW_CONNECTION : getSshConnection();
        if (connection === null) {
            return null;
        }

        const text = formatConnection(item, connection);
        return text.length > 0 ? text : null;
    }

    getCustomKeybinds(item?: WidgetItem): CustomKeybind[] {
        const keybinds = getFormatKeybinds(item, FORMAT_OPTIONS);
        if (item && isNerdFontEnabled(item, FORMAT_OPTIONS)) {
            return [...keybinds, getSymbolKeybind()];
        }
        return keybinds;
    }

    renderEditor(props: WidgetEditorProps) {
        return renderSymbolSlotsEditor(props, [ICON_SLOT]);
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(_item: WidgetItem): boolean { return true; }
}
