import type { WidgetItem } from '../types/Widget';
import type { GitChangeCounts } from '../utils/git';

import { GitLineCountWidget } from './shared/git-count-widget';
import {
    getSlotSymbol,
    type SymbolSlot
} from './shared/symbol-override';

const INSERTIONS_SLOT: SymbolSlot = { id: 'symbolInsertions', label: 'Insertions', defaultSymbol: '+' };
const DELETIONS_SLOT: SymbolSlot = { id: 'symbolDeletions', label: 'Deletions', defaultSymbol: '-' };

export class GitChangesWidget extends GitLineCountWidget {
    protected readonly zeroLabel = 'when there are no changes';
    protected readonly slots = [INSERTIONS_SLOT, DELETIONS_SLOT];

    getDefaultColor(): string { return 'yellow'; }
    getDescription(): string { return 'Shows git changes count (+insertions, -deletions)'; }
    getDetails(): string { return 'Lines added and removed in staged and unstaged changes together, as (+42,-10). It counts the whole repository even from a subdirectory; untracked files are not counted, as git diff does not see them. Shows (no git) outside a repository, and the zero state can hide it while there are no changes.'; }
    getDisplayName(): string { return 'Git Changes'; }

    protected isZero(changes: GitChangeCounts): boolean {
        return changes.insertions === 0 && changes.deletions === 0;
    }

    // The lines added and removed together, for threshold colors
    protected countLines(changes: GitChangeCounts): number {
        return changes.insertions + changes.deletions;
    }

    protected formatCounts(item: WidgetItem, changes: GitChangeCounts): string {
        return `(${getSlotSymbol(item, INSERTIONS_SLOT)}${changes.insertions},${getSlotSymbol(item, DELETIONS_SLOT)}${changes.deletions})`;
    }
}
