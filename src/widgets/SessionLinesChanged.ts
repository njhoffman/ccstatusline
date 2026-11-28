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

import { isHidden } from './shared/hideable';
import {
    getSlotSymbol,
    getSymbolKeybind,
    renderSymbolSlotsEditor,
    type SymbolSlot
} from './shared/symbol-override';

// The same glyph keys as Git Changes, so a glyph set on one reads the same on
// the other
const ADDED_SLOT: SymbolSlot = { id: 'symbolInsertions', label: 'Added', defaultSymbol: '+' };
const REMOVED_SLOT: SymbolSlot = { id: 'symbolDeletions', label: 'Removed', defaultSymbol: '-' };
const SLOTS = [ADDED_SLOT, REMOVED_SLOT];

const ZERO_HIDEABLE_STATE: HideableState = { key: 'zero', label: 'when no lines have changed' };

interface LineCounts {
    added: number;
    removed: number;
}

const PREVIEW_COUNTS: LineCounts = { added: 156, removed: 23 };

// Claude Code reports the counts in the status JSON once the session has edited
// a file. With neither count reported there is nothing to show; a missing one
// beside the other is 0.
function getLineCounts(context: RenderContext): LineCounts | null {
    const cost = context.data?.cost;
    const added = cost?.total_lines_added;
    const removed = cost?.total_lines_removed;
    if (added === undefined && removed === undefined) {
        return null;
    }

    return { added: added ?? 0, removed: removed ?? 0 };
}

export class SessionLinesChangedWidget implements Widget {
    getDefaultColor(): string { return 'yellow'; }
    getDescription(): string { return 'Shows the lines Claude added and removed this session (+added,-removed)'; }
    getDetails(): string { return 'Lines added and removed by Claude\'s edits this session, as reported by Claude Code. Unlike Git Changes, this is not the working-tree diff: it counts every edit Claude made, including ones since committed or undone, and none of yours.'; }
    getDisplayName(): string { return 'Session Lines Changed'; }
    getCategory(): string { return 'Session'; }
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return { displayText: this.getDisplayName() };
    }

    getHideableStates(): HideableState[] {
        return [ZERO_HIDEABLE_STATE];
    }

    getCustomKeybinds(): CustomKeybind[] {
        return [getSymbolKeybind()];
    }

    renderEditor(props: WidgetEditorProps) {
        return renderSymbolSlotsEditor(props, SLOTS);
    }

    render(item: WidgetItem, context: RenderContext, _settings: Settings): string | null {
        const counts = context.isPreview ? PREVIEW_COUNTS : getLineCounts(context);
        if (counts === null) {
            return null;
        }

        if (counts.added === 0 && counts.removed === 0 && isHidden(item, ZERO_HIDEABLE_STATE.key)) {
            return null;
        }

        const text = `${getSlotSymbol(item, ADDED_SLOT)}${counts.added},${getSlotSymbol(item, REMOVED_SLOT)}${counts.removed}`;
        return item.rawValue ? text : `(${text})`;
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(_item: WidgetItem): boolean { return true; }
}
