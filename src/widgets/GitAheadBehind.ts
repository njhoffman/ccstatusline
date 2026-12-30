import { getColorLevelString } from '../types/ColorLevel';
import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    CustomKeybind,
    HideableState,
    ThresholdStop,
    Widget,
    WidgetEditorDisplay,
    WidgetEditorProps,
    WidgetItem
} from '../types/Widget';
import { applyColors } from '../utils/colors';
import {
    getDotbareAheadBehind,
    isInDotbareDir
} from '../utils/dotbare-git';
import {
    getGitAheadBehind,
    isInsideGitWorkTree
} from '../utils/git';

import {
    DOTBARE_PART,
    paintDotbare
} from './shared/dotbare-color';
import {
    NO_GIT_HIDEABLE_STATE,
    NO_UPSTREAM_HIDEABLE_STATE,
    isHidden
} from './shared/hideable';
import { renderPartColorsEditor } from './shared/part-colors-editor';
import {
    getSlotSymbol,
    getSymbolKeybind,
    renderSymbolSlotsEditor,
    type SymbolSlot
} from './shared/symbol-override';

const AHEAD_SLOT: SymbolSlot = { id: 'symbolAhead', label: 'Ahead', defaultSymbol: '↑' };
const BEHIND_SLOT: SymbolSlot = { id: 'symbolBehind', label: 'Behind', defaultSymbol: '↓' };

// The preview's sample: 2 commits ahead, 3 behind
const PREVIEW_AHEAD = 2;
const PREVIEW_BEHIND = 3;

const EDIT_PART_COLORS_ACTION = 'edit-part-colors';

const ZERO_HIDEABLE_STATE: HideableState = { key: 'zero', label: 'when not diverged (↑0↓0)', defaultEnabled: true };

export class GitAheadBehindWidget implements Widget {
    getDefaultColor(): string { return 'cyan'; }
    getDescription(): string { return 'Shows commits ahead/behind upstream (↑2↓3), for the dotbare repository in a directory dotbare tracks'; }
    getDetails(): string { return 'Commits the current branch has that its upstream lacks (↑) and the other way round (↓), e.g. ↑2↓3, as of the last fetch. Hidden while level (↑0↓0) unless that state is shown; (no upstream) when the branch tracks nothing, and (no git) outside a repository. In a directory dotbare tracks it counts the dotbare repository\'s commits, in a color of its own.'; }
    getDisplayName(): string { return 'Git Ahead/Behind'; }
    getCategory(): string { return 'Git'; }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return { displayText: this.getDisplayName() };
    }

    getHideableStates(): HideableState[] {
        return [NO_GIT_HIDEABLE_STATE, NO_UPSTREAM_HIDEABLE_STATE, ZERO_HIDEABLE_STATE];
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const aheadSymbol = getSlotSymbol(item, AHEAD_SLOT);
        const behindSymbol = getSlotSymbol(item, BEHIND_SLOT);

        if (context.isPreview) {
            if (item.rawValue)
                return `${PREVIEW_AHEAD},${PREVIEW_BEHIND}`;
            return `${aheadSymbol}${PREVIEW_AHEAD}${behindSymbol}${PREVIEW_BEHIND}`;
        }

        let result: { ahead: number; behind: number } | null;
        let dotbare = false;
        if (isInsideGitWorkTree(context)) {
            result = getGitAheadBehind(context);
        } else if (isInDotbareDir(context)) {
            dotbare = true;
            result = getDotbareAheadBehind(context);
        } else {
            return isHidden(item, NO_GIT_HIDEABLE_STATE.key) ? null : '(no git)';
        }

        if (!result) {
            return isHidden(item, NO_UPSTREAM_HIDEABLE_STATE.key) ? null : '(no upstream)';
        }

        const text = this.format(item, result, aheadSymbol, behindSymbol);
        return text !== null && dotbare ? paintDotbare(text, item, settings) : text;
    }

    private format(item: WidgetItem, result: { ahead: number; behind: number }, aheadSymbol: string, behindSymbol: string): string | null {
        if (result.ahead === 0 && result.behind === 0) {
            if (isHidden(item, ZERO_HIDEABLE_STATE.key, ZERO_HIDEABLE_STATE.defaultEnabled)) {
                return null;
            }

            return item.rawValue ? '0,0' : `${aheadSymbol}0${behindSymbol}0`;
        }

        if (item.rawValue) {
            return `${result.ahead},${result.behind}`;
        }

        const parts: string[] = [];
        if (result.ahead > 0)
            parts.push(`${aheadSymbol}${result.ahead}`);
        if (result.behind > 0)
            parts.push(`${behindSymbol}${result.behind}`);

        return parts.join('');
    }

    getCustomKeybinds(): CustomKeybind[] {
        return [
            getSymbolKeybind(),
            { key: 'p', label: '(p)art colors', action: EDIT_PART_COLORS_ACTION }
        ];
    }

    renderEditor(props: WidgetEditorProps) {
        if (props.action === EDIT_PART_COLORS_ACTION) {
            return renderPartColorsEditor(props, {
                title: 'Git Ahead/Behind',
                parts: [DOTBARE_PART],
                // The counts as a directory dotbare tracks shows them
                sample: (draft) => {
                    const settings = props.settings;
                    if (!settings) {
                        return '';
                    }
                    const text = paintDotbare(this.format(draft, { ahead: PREVIEW_AHEAD, behind: PREVIEW_BEHIND }, getSlotSymbol(draft, AHEAD_SLOT), getSlotSymbol(draft, BEHIND_SLOT)) ?? '', draft, settings);
                    return applyColors(text, draft.color ?? this.getDefaultColor(), undefined, false, getColorLevelString(settings.colorLevel), undefined, true);
                }
            });
        }
        return renderSymbolSlotsEditor(props, [AHEAD_SLOT, BEHIND_SLOT]);
    }

    getNumericValue(context: RenderContext, _item: WidgetItem): number | null {
        if (context.isPreview)
            return PREVIEW_AHEAD + PREVIEW_BEHIND;
        const result = isInsideGitWorkTree(context)
            ? getGitAheadBehind(context)
            : (isInDotbareDir(context) ? getDotbareAheadBehind(context) : null);
        if (!result)
            return null;
        // Return total divergence (ahead + behind)
        return result.ahead + result.behind;
    }

    getThresholdPreset(_item: WidgetItem): ThresholdStop[] {
        return [];
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(_item: WidgetItem): boolean { return true; }
}
