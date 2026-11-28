import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    HideableState,
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';
import {
    getAutoCompactConfig,
    resolveClaudeConfigCwd
} from '../utils/claude-settings';
import { getContextWindowMetrics } from '../utils/context-window';
import {
    getContextConfig,
    getModelContextIdentifier
} from '../utils/model-context';
import { median } from '../utils/turn-growth';

import { isHidden } from './shared/hideable';
import { formatRawOrLabeledValue } from './shared/raw-or-labeled';

const LABEL = 'Compact in: ';

// The typical growth is the median of the newest turns, so one turn that read
// a large file doesn't swing it, and it follows a change in the work within a
// few turns
export const RECENT_TURNS = 5;
export const MIN_TURNS = 2;
export const FAR_TURNS = 20;

const FAR_HIDEABLE_STATE: HideableState = { key: 'far', label: `when more than ${FAR_TURNS} turns away` };

export type TurnsEstimate = { kind: 'due' } | { kind: 'turns'; turns: number };

/**
 * Turns left before the context reaches the usable window, from the room left
 * and the median growth of the newest turns. Null without enough finished
 * turns since the last compaction, or when the context isn't growing.
 */
export function estimateTurnsUntilCompaction(growths: number[], contextLength: number, usableTokens: number): TurnsEstimate | null {
    const room = usableTokens - contextLength;
    if (room <= 0) {
        return { kind: 'due' };
    }

    if (growths.length < MIN_TURNS) {
        return null;
    }

    const typicalGrowth = median(growths.slice(-RECENT_TURNS));
    if (typicalGrowth === null || typicalGrowth <= 0) {
        return null;
    }

    return { kind: 'turns', turns: Math.floor(room / typicalGrowth) };
}

function formatEstimate(item: WidgetItem, estimate: TurnsEstimate): string {
    if (estimate.kind === 'due') {
        return item.rawValue ? '0' : 'compact due';
    }

    if (item.rawValue) {
        return String(estimate.turns);
    }
    return `~${estimate.turns} ${estimate.turns === 1 ? 'turn' : 'turns'}`;
}

export class TurnsUntilCompactionWidget implements Widget {
    getDefaultColor(): string { return 'yellow'; }
    getDescription(): string { return 'Estimates how many turns are left before auto-compaction'; }
    getDetails(): string { return `Room left under the usable window (where Claude Code auto-compacts; see Context % (usable)) divided by how much the context grew per turn, a turn being one prompt and every tool call that answers it. Uses the median of the last ${RECENT_TURNS} turns since the last compaction, and shows nothing until ${MIN_TURNS} turns have finished or while the context isn't growing.`; }
    getDisplayName(): string { return 'Turns Until Compaction'; }
    getCategory(): string { return 'Context'; }
    getLabelPrefix(): string { return LABEL; }
    getEditorDisplay(_item: WidgetItem): WidgetEditorDisplay {
        return { displayText: this.getDisplayName() };
    }

    getHideableStates(): HideableState[] {
        return [FAR_HIDEABLE_STATE];
    }

    render(item: WidgetItem, context: RenderContext, _settings: Settings): string | null {
        if (context.isPreview) {
            return formatRawOrLabeledValue(item, LABEL, formatEstimate(item, { kind: 'turns', turns: 6 }));
        }

        const contextWindowMetrics = getContextWindowMetrics(context.data);
        const contextLength = contextWindowMetrics.contextLengthTokens ?? context.tokenMetrics?.contextLength ?? null;
        if (contextLength === null || contextLength === 0) {
            return null;
        }

        const contextConfig = getContextConfig(
            getModelContextIdentifier(context.data?.model),
            contextWindowMetrics.windowSize,
            getAutoCompactConfig(resolveClaudeConfigCwd(context))
        );
        const estimate = estimateTurnsUntilCompaction(context.turnGrowths ?? [], contextLength, contextConfig.usableTokens);
        if (!estimate) {
            return null;
        }
        if (estimate.kind === 'turns' && estimate.turns > FAR_TURNS && isHidden(item, FAR_HIDEABLE_STATE.key)) {
            return null;
        }

        return formatRawOrLabeledValue(item, LABEL, formatEstimate(item, estimate));
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(_item: WidgetItem): boolean { return true; }
}
