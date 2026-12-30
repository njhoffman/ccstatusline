import type {
    Widget,
    WidgetItem
} from '../types/Widget';
import {
    BAR_ANIMATE_KEY,
    BAR_GRADIENT_KEY,
    BAR_HIGHLIGHT_KEY,
    BAR_REVERSE_KEY,
    BAR_SPEED_KEY,
    BAR_STYLE_KEY
} from '../utils/bar-style';
import {
    THRESHOLDS_KEY,
    THRESHOLD_BLEND_KEY
} from '../utils/threshold-colors';
import {
    getFullWidgetCatalog,
    getWidget,
    resolveLegacyWidgetType,
    type WidgetCatalogEntry
} from '../utils/widgets';

import {
    PROGRAM,
    WIDGETS_TOPIC,
    type Row,
    type Topic,
    type TopicNote
} from './spec';

// The widget pages, ccstatusline help widgets and help widget TYPE, and the
// widget types the completions offer, made from the widget manifest and the
// widgets themselves. Loading every widget costs more than the rest of help,
// so only these pages and the completion scripts import this module.

const MAX_SUMMARY = 70;

/**
 * A widget's description as a help line 1 and completion description: its
 * first sentence without the period, cut at a clause, else a word, to fit 70
 * characters. The whole description is on the widget's page.
 */
export function widgetSummary(description: string): string {
    const firstLine = description.split('\n')[0] ?? '';
    const sentence = (/^(.*?[^.])\.(?:\s|$)/.exec(firstLine)?.[1] ?? firstLine).replace(/\.$/, '').trim();
    if (sentence.length <= MAX_SUMMARY) {
        return sentence;
    }
    // A clause ends at a comma, semicolon, colon, dash or opening parenthesis outside parentheses
    let depth = 0;
    let clauseEnd: number | undefined;
    for (let index = 0; index <= MAX_SUMMARY && index < sentence.length; index++) {
        const char = sentence.charAt(index);
        const next = sentence.charAt(index + 1);
        if (depth === 0 && index >= 25 && ((/[,;:]/.test(char) && next === ' ') || (char === ' ' && (next === '(' || sentence.startsWith('- ', index + 1))))) {
            clauseEnd = index;
        }
        depth += char === '(' ? 1 : char === ')' && depth > 0 ? -1 : 0;
    }
    if (clauseEnd !== undefined) {
        return sentence.slice(0, clauseEnd);
    }
    const cut = sentence.slice(0, MAX_SUMMARY - 3);
    return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 1)).replace(/[,;:]$/, '')}...`;
}

/** Every widget type, as the catalog has them. */
export function widgetCatalog(): WidgetCatalogEntry[] {
    return getFullWidgetCatalog();
}

/** Each widget type with its summary, for the completions. */
export function widgetRows(): Row[] {
    return widgetCatalog().map((entry): Row => [entry.type, widgetSummary(entry.description)]);
}

/** ccstatusline help widgets: the widgets topic with every type, by category. */
export function widgetsTopic(): Topic {
    const groups = new Map<string, Row[]>();
    for (const entry of widgetCatalog()) {
        const rows = groups.get(entry.category) ?? [];
        rows.push([entry.type, widgetSummary(entry.description)]);
        groups.set(entry.category, rows);
    }
    return {
        ...WIDGETS_TOPIC,
        argGroups: [...groups].map(([title, rows]) => ({ title, rows }))
    };
}

// What fn returns, or fallback when it throws: a widget's editor code run outside the editor
function tryOr<T>(fn: () => T, fallback: T): T {
    try {
        return fn();
    } catch {
        return fallback;
    }
}

// "(l)ink to repo" reads "Link to repo", "(u) show remaining" "Show remaining"
function keybindText(label: string): string {
    const text = label.replace(/^\(\w\)\s+/, '').replace(/\((\w)\)/, '$1').trim();
    return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * The metadata keys the editor's keys set on a new item of the widget, each
 * with the key that sets it: found by trying each key's action a few times
 * on a new item, as the editor would, and seeing what it adds.
 */
function keybindMetadata(widget: Widget, type: string): Row[] {
    const base: WidgetItem = { id: 'help', type };
    const found = new Map<string, string>();
    for (const keybind of tryOr(() => widget.getCustomKeybinds?.(base) ?? [], [])) {
        let item = base;
        // Enough to step through a cycle of a few values
        for (let step = 0; step < 4; step++) {
            const next = tryOr(() => widget.handleEditorAction?.(keybind.action, item) ?? null, null);
            if (!next) {
                break;
            }
            for (const key of Object.keys(next.metadata ?? {})) {
                if (!found.has(key) && !Object.hasOwn(item.metadata ?? {}, key)) {
                    found.set(key, `${keybindText(keybind.label)} (the ${keybind.key} key in the editor)`);
                }
            }
            item = next;
        }
    }
    return [...found];
}

/** The metadata keys of a widget's item in settings.json, each with what it does. */
function metadataRows(widget: Widget, type: string): Row[] {
    const base: WidgetItem = { id: 'help', type };
    const rows: Row[] = [];
    const states = widget.getHideableStates?.(base) ?? [];
    if (states.length > 0) {
        const defaults = states.filter(state => state.defaultEnabled).map(state => state.key);
        const list = states.map(state => `${state.key}: ${state.label}`).join('; ');
        rows.push(['hide', `The states to hide in rather than show a placeholder, comma-separated; ${list} (default: ${defaults.length > 0 ? defaults.join(',') : 'none'})`]);
    }
    rows.push(...keybindMetadata(widget, type).filter(([key]) => key !== 'hide'));
    const labelPrefix = tryOr(() => widget.getLabelPrefix?.(base), undefined);
    if (labelPrefix !== undefined && !rows.some(([key]) => key === 'label')) {
        rows.push(['label', `The label before the value, in place of "${labelPrefix.trim()}"`]);
    }
    if (widget.getThresholdPreset && widget.getNumericValue) {
        rows.push(
            [THRESHOLDS_KEY, 'Threshold colors, value:color pairs: from each value up, the item takes that color (the T key in the editor)'],
            [THRESHOLD_BLEND_KEY, 'true blends between neighboring threshold colors instead of stepping']
        );
    }
    if (widget.hasProgressBar?.()) {
        rows.push(
            [BAR_STYLE_KEY, 'The progress bar\'s style (the B key in the editor)'],
            [BAR_GRADIENT_KEY, 'The bar\'s gradient, or off'],
            [BAR_ANIMATE_KEY, 'How a moving bar animates'],
            [BAR_SPEED_KEY, 'How far an animated bar moves on each draw'],
            [BAR_REVERSE_KEY, 'true fills the bar from its other end'],
            [BAR_HIGHLIGHT_KEY, 'The color an animation brightens toward']
        );
    }
    const seen = new Set<string>();
    return rows.filter(([key]) => !seen.has(key) && seen.add(key));
}

/** The page of a widget type (ccstatusline help widget TYPE), or null for a type ccstatusline doesn't know. */
export function widgetTopic(name: string): Topic | null {
    const type = resolveLegacyWidgetType(name);
    const entry = widgetCatalog().find(candidate => candidate.type === type);
    if (!entry) {
        return null;
    }
    const widget = getWidget(type);
    const notes: TopicNote[] = [];
    if (entry.details) {
        notes.push(entry.details);
    }
    notes.push(`${entry.displayName}, in the ${entry.category} category of the editor's widget picker; its type in settings.json is ${type}.`);
    const metadata = widget ? metadataRows(widget, type) : [];
    if (metadata.length > 0) {
        notes.push({ title: 'Its metadata keys in settings.json, which the editor sets:', rows: metadata });
    }
    return {
        name: `widget ${type}`,
        summary: widgetSummary(entry.description),
        usage: [`${PROGRAM} help widget ${type}`],
        description: entry.description,
        notes,
        examples: [
            [PROGRAM, `Open the editor, to add ${entry.displayName} to a line from the widget picker`],
            [`${PROGRAM} help widgets`, 'Every widget type, by category']
        ],
        seeAlso: [`${PROGRAM} help widgets`]
    };
}
