import { getColorLevelString } from '../types/ColorLevel';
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
import {
    NOTIFY_STATUSES,
    resolveNotifyStatus,
    type NotifyStatus
} from '../utils/claude-tasks';
import { applyColors } from '../utils/colors';
import type { TmuxRunner } from '../utils/test-progress';

import { makeModifierText } from './shared/editor-display';
import { isHidden } from './shared/hideable';
import { removeMetadataKeys } from './shared/metadata';
import {
    isPartColorsEnabled,
    makePartPainter,
    type ColorPart,
    type PartPainter
} from './shared/part-colors';
import { renderPartColorsEditor } from './shared/part-colors-editor';
import { formatRawOrLabeledValue } from './shared/raw-or-labeled';
import {
    findContextPane,
    makePaneTmux
} from './shared/session-pane';
import {
    SYMBOL_OVERRIDE_ACTION,
    getSlotSymbol,
    getSymbolKeybind,
    joinSymbol,
    renderSymbolSlotsEditor,
    type SymbolSlot
} from './shared/symbol-override';

const LABEL = 'Notify: ';
const DEFAULT_COLOR = 'cyan';

const FORMAT_KEY = 'format';
const PLAIN_WORD_KEY = 'plainWord';

const CYCLE_FORMAT_ACTION = 'cycle-format';
const TOGGLE_PLAIN_WORD_ACTION = 'toggle-plain-word';
const EDIT_PART_COLORS_ACTION = 'edit-part-colors';

const FORMATS = ['icon-word', 'icon', 'word'] as const;
type NotifyFormat = typeof FORMATS[number];

const WORD_PART: ColorPart = { key: 'word', label: 'word', defaultColor: 'brightBlack' };
const STATUS_PARTS: Record<NotifyStatus, ColorPart> = {
    off: { key: 'off', label: 'icon, off', defaultColor: 'brightBlack' },
    tests: { key: 'tests', label: 'icon, tests', defaultColor: 'cyan' },
    all: { key: 'all', label: 'icon, all', defaultColor: 'cyan' }
};
const PARTS: ColorPart[] = [...NOTIFY_STATUSES.map(status => STATUS_PARTS[status]), WORD_PART];

// md-bell-badge for off and tests, md-bell-ring for all
const ICON_SLOTS: Record<NotifyStatus, SymbolSlot> = {
    off: { id: 'iconOff', label: 'Off', defaultSymbol: '\u{F0E81}' },
    tests: { id: 'iconTests', label: 'Tests', defaultSymbol: '\u{F0E81}' },
    all: { id: 'iconAll', label: 'All', defaultSymbol: '\u{F0D59}' }
};

const HIDEABLE_STATES: Record<NotifyStatus, HideableState> = {
    off: { key: 'off', label: 'when notifications are off' },
    tests: { key: 'tests', label: 'when only test runs notify' },
    all: { key: 'all', label: 'when tasks and test runs notify' }
};

function getFormat(item: WidgetItem): NotifyFormat {
    return FORMATS.find(format => format === item.metadata?.[FORMAT_KEY]) ?? 'icon-word';
}

function isPlainWord(item: WidgetItem): boolean {
    return item.metadata?.[PLAIN_WORD_KEY] === 'true';
}

// Sets a metadata value, leaving the key out at its default
function setValue(item: WidgetItem, key: string, value: string | null): WidgetItem {
    const cleaned = removeMetadataKeys(item, [key]);
    return value === null ? cleaned : { ...cleaned, metadata: { ...cleaned.metadata, [key]: value } };
}

/** The status as the item shows it: its icon, its word, or both. */
export function formatNotify(status: NotifyStatus, item: WidgetItem, paint: PartPainter = text => text): string {
    const format = getFormat(item);
    const icon = format === 'word' ? '' : paint(getSlotSymbol(item, ICON_SLOTS[status]), STATUS_PARTS[status]);
    if (format === 'icon') {
        return icon;
    }
    return joinSymbol(icon, paint(isPlainWord(item) ? status : `(${status})`, WORD_PART));
}

/** The session's notification status; null when its tmux pane can't be told. */
function resolveNotify(context: RenderContext, env: NodeJS.ProcessEnv = process.env, tmux: TmuxRunner = makePaneTmux(env)): NotifyStatus | null {
    const pane = findContextPane(context, env, tmux);
    return pane !== null && 'pane' in pane ? resolveNotifyStatus(pane.pane, env, tmux) : null;
}

function renderStatus(status: NotifyStatus, item: WidgetItem, settings: Settings): string | null {
    const paint = makePartPainter(item, {
        colorLevel: getColorLevelString(settings.colorLevel),
        colorsDisabled: settings.colorLevel === 0
    });
    const text = formatNotify(status, item, paint);
    // A blanked icon shown alone leaves nothing to label
    return text === '' ? null : formatRawOrLabeledValue(item, LABEL, text);
}

export class TestNotifyWidget implements Widget {
    getDefaultColor(): string { return DEFAULT_COLOR; }
    getDescription(): string { return 'Shows whether this session\'s tasks and test runs go to the claude-tasks notification'; }
    getDetails(): string { return 'The session\'s notification status as an icon, a word or both: off (nothing), tests (test runs only) or all (background tasks and test runs). Set it with claude-tasks notify [off|tests|all|next], which writes the @claude_notify tmux option; CLAUDE_NOTIFY in the environment wins. Each status has its own icon and color, and can be hidden. Shows nothing outside tmux, or when the session\'s pane can\'t be told.'; }
    getDisplayName(): string { return 'Test Notify'; }
    getCategory(): string { return 'Environment'; }
    getLabelPrefix(): string { return LABEL; }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        const format = getFormat(item);
        const modifiers: string[] = [];
        if (format !== 'icon-word') {
            modifiers.push(`${format} only`);
        }
        if (format !== 'icon' && isPlainWord(item)) {
            modifiers.push('no ()');
        }
        if (!isPartColorsEnabled(item)) {
            modifiers.push('no part colors');
        }
        return {
            displayText: this.getDisplayName(),
            modifierText: makeModifierText(modifiers)
        };
    }

    getCustomKeybinds(item?: WidgetItem): CustomKeybind[] {
        const format = item === undefined ? 'icon-word' : getFormat(item);
        const keybinds: CustomKeybind[] = [{ key: 'f', label: '(f)ormat', action: CYCLE_FORMAT_ACTION }];
        if (format !== 'icon') {
            keybinds.push({ key: 's', label: 'parenthe(s)es', action: TOGGLE_PLAIN_WORD_ACTION });
        }
        if (format !== 'word') {
            keybinds.push(getSymbolKeybind());
        }
        keybinds.push({ key: 'p', label: '(p)art colors', action: EDIT_PART_COLORS_ACTION });
        return keybinds;
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        if (action === CYCLE_FORMAT_ACTION) {
            const next = FORMATS[(FORMATS.indexOf(getFormat(item)) + 1) % FORMATS.length] ?? 'icon-word';
            return setValue(item, FORMAT_KEY, next === 'icon-word' ? null : next);
        }
        if (action === TOGGLE_PLAIN_WORD_ACTION) {
            return setValue(item, PLAIN_WORD_KEY, isPlainWord(item) ? null : 'true');
        }
        // The icons and part colors open editors
        return null;
    }

    renderEditor(props: WidgetEditorProps) {
        if (props.action === SYMBOL_OVERRIDE_ACTION) {
            return renderSymbolSlotsEditor(props, NOTIFY_STATUSES.map(status => ICON_SLOTS[status]));
        }
        return renderPartColorsEditor(props, {
            title: 'Test Notify',
            parts: PARTS,
            // Every status, so each color shows
            sample: (draft) => {
                const settings = props.settings;
                if (!settings) {
                    return '';
                }
                const colorLevel = getColorLevelString(settings.colorLevel);
                return NOTIFY_STATUSES
                    .map(status => applyColors(renderStatus(status, draft, settings) ?? '', draft.color ?? DEFAULT_COLOR, undefined, false, colorLevel, undefined, true))
                    .join('   ');
            }
        });
    }

    getHideableStates(): HideableState[] {
        return NOTIFY_STATUSES.map(status => HIDEABLE_STATES[status]);
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        if (context.isPreview) {
            return renderStatus('all', item, settings);
        }
        const status = resolveNotify(context);
        return status === null || isHidden(item, HIDEABLE_STATES[status].key) ? null : renderStatus(status, item, settings);
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(_item: WidgetItem): boolean { return true; }
    colorsOnlyItsRuns(item: WidgetItem): boolean { return isPartColorsEnabled(item); }
}
