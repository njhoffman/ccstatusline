import type { RenderContext } from '../types/RenderContext';
import type {
    CustomKeybind,
    WidgetEditorProps,
    WidgetItem
} from '../types/Widget';
import { getGitStatus } from '../utils/git';

import { GitStatusWidgetBase } from './shared/git-status-widget';
import {
    getSlotSymbol,
    getSymbolKeybind,
    renderSymbolSlotsEditor,
    type SymbolSlot
} from './shared/symbol-override';

const CLEAN_SLOT: SymbolSlot = { id: 'symbolClean', label: 'Clean', defaultSymbol: '✓' };
const DIRTY_SLOT: SymbolSlot = { id: 'symbolDirty', label: 'Dirty', defaultSymbol: '✗' };

export class GitCleanStatusWidget extends GitStatusWidgetBase {
    getDefaultColor(): string { return 'green'; }
    getDescription(): string { return 'Shows ✓ when the working tree is clean and ✗ when it is dirty'; }
    getDetails(): string { return '✓ while the work tree has nothing staged, unstaged, untracked or conflicted, ✗ otherwise; raw value shows clean or dirty, and g changes both glyphs. Shows (no git) outside a repository, and nothing when git status fails rather than claiming a clean tree.'; }
    getDisplayName(): string { return 'Git Clean Status'; }

    protected renderPreview(item: WidgetItem): string {
        return item.rawValue ? 'clean' : getSlotSymbol(item, CLEAN_SLOT);
    }

    protected renderInWorkTree(item: WidgetItem, context: RenderContext): string | null {
        const status = getGitStatus(context);
        if (!status) {
            return null;
        }

        const clean = !status.staged && !status.unstaged && !status.untracked && !status.conflicts;
        if (item.rawValue) {
            return clean ? 'clean' : 'dirty';
        }

        return clean ? getSlotSymbol(item, CLEAN_SLOT) : getSlotSymbol(item, DIRTY_SLOT);
    }

    getCustomKeybinds(): CustomKeybind[] {
        return [getSymbolKeybind()];
    }

    renderEditor(props: WidgetEditorProps) {
        return renderSymbolSlotsEditor(props, [CLEAN_SLOT, DIRTY_SLOT]);
    }

    supportsRawValue(): boolean { return true; }
}
