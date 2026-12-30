import type { RenderContext } from '../types/RenderContext';
import type {
    CustomKeybind,
    WidgetEditorProps,
    WidgetItem
} from '../types/Widget';
import { getJjChangeCounts } from '../utils/jj';

import { JjWidgetBase } from './shared/jj-widget-base';
import {
    getSlotSymbol,
    getSymbolKeybind,
    renderSymbolSlotsEditor,
    type SymbolSlot
} from './shared/symbol-override';

const DELETIONS_SLOT: SymbolSlot = { id: 'symbolDeletions', label: 'Deletions', defaultSymbol: '-' };

export class JjDeletionsWidget extends JjWidgetBase<number> {
    protected readonly previewValue = 10;
    protected readonly noJjText = '(no jj)';

    getDefaultColor(): string { return 'red'; }
    getDescription(): string { return 'Shows jujutsu deletions count'; }
    getDetails(): string { return 'Lines removed in the working-copy change against its parent, from jj diff --stat, as -10. Shows (no jj) outside a jj repository, and also when jj diff fails or times out, as in a stale workspace, rather than a zero count.'; }
    getDisplayName(): string { return 'JJ Deletions'; }

    protected getValue(context: RenderContext): number | null {
        return getJjChangeCounts(context)?.deletions ?? null;
    }

    protected formatValue(item: WidgetItem, deletions: number): string {
        return `${getSlotSymbol(item, DELETIONS_SLOT)}${deletions}`;
    }

    getCustomKeybinds(): CustomKeybind[] {
        return [getSymbolKeybind()];
    }

    renderEditor(props: WidgetEditorProps) {
        return renderSymbolSlotsEditor(props, [DELETIONS_SLOT]);
    }

    supportsRawValue(): boolean { return false; }
}
