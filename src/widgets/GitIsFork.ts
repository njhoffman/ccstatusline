import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    CustomKeybind,
    HideableState,
    Widget,
    WidgetEditorDisplay,
    WidgetEditorProps,
    WidgetItem
} from '../types/Widget';
import { isInsideGitWorkTree } from '../utils/git';
import { getForkStatus } from '../utils/git-remote';

import {
    NO_GIT_HIDEABLE_STATE,
    isHidden
} from './shared/hideable';
import {
    getSymbol,
    getSymbolKeybind,
    renderSymbolOverrideEditor
} from './shared/symbol-override';

const DEFAULT_SYMBOL = '⑂';
const NOT_FORK_HIDEABLE_STATE: HideableState = { key: 'not-fork', label: 'when the repository is not a fork', defaultEnabled: true };
const NOT_FORK_TEXT = '(no fork)';

export class GitIsForkWidget implements Widget {
    getDefaultColor(): string { return 'yellow'; }
    getDescription(): string { return 'Shows fork indicator when repo is a fork of upstream'; }
    getDetails(): string { return '⑂ when the repository is a fork: origin and an upstream remote (or a remote named fork) point at different repositories. Otherwise it is hidden, or shows (no fork) with the not-fork hide state off; raw value shows true or false, and g changes the glyph. Shows (no git) outside a repository.'; }
    getDisplayName(): string { return 'Git Is Fork'; }
    getCategory(): string { return 'Git'; }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return { displayText: this.getDisplayName() };
    }

    getHideableStates(): HideableState[] {
        return [NO_GIT_HIDEABLE_STATE, NOT_FORK_HIDEABLE_STATE];
    }

    getCustomKeybinds(): CustomKeybind[] {
        return [getSymbolKeybind()];
    }

    renderEditor(props: WidgetEditorProps) {
        return renderSymbolOverrideEditor(props, DEFAULT_SYMBOL);
    }

    render(item: WidgetItem, context: RenderContext, _settings: Settings): string | null {
        const symbol = getSymbol(item, DEFAULT_SYMBOL);

        if (context.isPreview) {
            return item.rawValue ? 'true' : symbol;
        }

        if (!isInsideGitWorkTree(context)) {
            return isHidden(item, NO_GIT_HIDEABLE_STATE.key) ? null : '(no git)';
        }

        const forkStatus = getForkStatus(context);

        if (forkStatus.isFork) {
            return item.rawValue ? 'true' : symbol;
        }

        // Not a fork
        if (isHidden(item, NOT_FORK_HIDEABLE_STATE.key, true)) {
            return null;
        }

        return item.rawValue ? 'false' : NOT_FORK_TEXT;
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(_item: WidgetItem): boolean { return true; }
}
