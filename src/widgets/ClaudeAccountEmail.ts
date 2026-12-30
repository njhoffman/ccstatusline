import * as fs from 'node:fs';

import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';
import { getClaudeJsonPath } from '../utils/claude-settings';

import { formatRawOrLabeledValue } from './shared/raw-or-labeled';

const LABEL = 'Account: ';

interface ClaudeJson { oauthAccount?: { emailAddress?: string } }

function readClaudeJsonAccountEmail(): string | null {
    try {
        const content = fs.readFileSync(getClaudeJsonPath(), 'utf-8');
        const data = JSON.parse(content) as ClaudeJson;
        const email = data.oauthAccount?.emailAddress;

        return typeof email === 'string' && email.length > 0 ? email : null;
    } catch {
        return null;
    }
}

export class ClaudeAccountEmailWidget implements Widget {
    getDefaultColor(): string { return 'blue'; }
    getDescription(): string { return 'Displays the email of the currently logged-in Claude account'; }
    getDetails(): string { return 'The email of the Claude account the usage credentials belong to, looked up from api.anthropic.com once per login, else from Claude Code\'s .claude.json. With several accounts it shows which one this session spends. Shows nothing when the lookup fails for the current login, rather than an address that may be stale.'; }
    getDisplayName(): string { return 'Claude Account Email'; }
    getCategory(): string { return 'Session'; }
    getLabelPrefix(): string { return LABEL; }
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return { displayText: this.getDisplayName() };
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        if (context.isPreview) {
            return formatRawOrLabeledValue(item, this.getLabelPrefix(), 'you@example.com');
        }

        // .claude.json's oauthAccount is written at login and can still name a
        // previous account after the credentials change (#538). A failed
        // lookup for an existing login must not fall back to that snapshot.
        if (context.accountEmail?.status === 'unavailable') {
            return null;
        }
        const email = context.accountEmail?.status === 'available'
            ? context.accountEmail.email
            : readClaudeJsonAccountEmail();
        if (email === null) {
            return null;
        }

        return formatRawOrLabeledValue(item, this.getLabelPrefix(), email);
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
}
