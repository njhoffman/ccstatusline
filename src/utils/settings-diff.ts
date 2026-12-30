// What changed between the settings the TUI loaded (or last saved) and the
// ones being edited: the quit prompt lists the changes and Ctrl+S sums up
// what it saved. Pure: it reads the two settings objects and nothing else.
import type { Settings } from '../types/Settings';
import type { WidgetItem } from '../types/Widget';

import { getWidget } from './widgets';

// In widget changes, widget tells one widget from another on its line (its
// id, made unique), so a widget that moved and changed counts once
export type SettingsChange
    = | { kind: 'line-added'; line: number; widgetCount: number }
        | { kind: 'line-removed'; line: number; widgetCount: number }
        | { kind: 'line-moved'; from: number; line: number }
        | { kind: 'widget-added' | 'widget-removed' | 'widget-moved'; line: number; widget: string; name: string }
        | { kind: 'widget-changed'; line: number; widget: string; name: string; options: string[] }
        | { kind: 'widget-replaced'; line: number; widget: string; name: string; newName: string; options: string[] }
        | { kind: 'setting'; label: string; from?: string; to?: string };

// Keys of the settings file that aren't settings a user edits, or that the
// line diff covers
const SKIPPED_SETTING_KEYS = new Set(['lines', 'version', 'forkVersion', 'updatemessage']);

const SETTING_LABELS: Record<string, string> = {
    colorLevel: 'Color level',
    defaultSeparator: 'Default separator',
    defaultPadding: 'Default padding',
    defaultPaddingSide: 'Padding side',
    inheritSeparatorColors: 'Inherit separator colors',
    overrideBackgroundColor: 'Override background color',
    overrideForegroundColor: 'Override foreground color',
    globalBold: 'Global bold',
    widgetStyle: 'Widget style',
    numberFormat: 'Number format',
    gitCacheTtlSeconds: 'Git cache time',
    terminalWidthCacheTtlSeconds: 'Terminal width cache time',
    stickyWidthSeconds: 'Sticky width time',
    maxLineWidth: 'Max line width',
    barStyle: 'Bar style',
    barGradient: 'Bar gradient',
    barAnimate: 'Bar animation',
    barReverse: 'Bar reverse',
    barHighlight: 'Bar highlight',
    barSpeed: 'Bar speed',
    refreshSeconds: 'Refresh interval',
    customCommandCacheTtlSeconds: 'Custom command cache time',
    minimalistMode: 'Minimalist mode',
    installation: 'Installation'
};

const POWERLINE_LABELS: Record<string, string> = {
    enabled: 'Powerline',
    separators: 'Powerline separators',
    separatorInvertBackground: 'Powerline separator inversion',
    startCaps: 'Powerline start caps',
    endCaps: 'Powerline end caps',
    theme: 'Powerline theme',
    autoAlign: 'Powerline auto-align',
    continueThemeAcrossLines: 'Powerline theme across lines',
    segmentCaps: 'Powerline segment caps'
};

const WIDGET_OPTION_LABELS: Record<string, string> = {
    color: 'color',
    backgroundColor: 'background',
    bold: 'bold',
    dim: 'dim',
    numberFormat: 'number format',
    character: 'character',
    rawValue: 'raw value',
    customText: 'text',
    customSymbol: 'symbol',
    commandPath: 'command',
    maxWidth: 'max width',
    minWidth: 'min width',
    stickyWidth: 'sticky width',
    widthAlign: 'width align',
    ellipsis: 'ellipsis',
    preserveColors: 'preserve colors',
    timeout: 'timeout',
    merge: 'merge',
    excludeFromAutoAlign: 'auto-align exclusion'
};

const METADATA_LABELS: Record<string, string> = {
    label: 'label',
    hide: 'hide states',
    refreshSeconds: 'refresh interval'
};

const COLOR_LEVEL_NAMES: Record<number, string> = {
    0: 'no color',
    1: '16 colors',
    2: '256 colors',
    3: 'truecolor'
};

// Values longer than this are named as changed without showing them
const MAX_SHOWN_VALUE_LENGTH = 24;

function isEqual(a: unknown, b: unknown): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}

export function getWidgetName(item: WidgetItem): string {
    if (item.type === 'separator') {
        return 'Separator';
    }
    if (item.type === 'flex-separator') {
        return 'Flex Separator';
    }
    return getWidget(item.type)?.getDisplayName() ?? item.type;
}

function formatValue(key: string, value: unknown): string | undefined {
    if (value === undefined || value === null) {
        return 'default';
    }
    if (typeof value === 'boolean') {
        return value ? 'on' : 'off';
    }
    if (key === 'colorLevel' && typeof value === 'number') {
        return COLOR_LEVEL_NAMES[value] ?? String(value);
    }
    if (typeof value === 'number') {
        return String(value);
    }
    if (typeof value === 'string') {
        const shown = JSON.stringify(value);
        return shown.length <= MAX_SHOWN_VALUE_LENGTH ? shown : undefined;
    }
    return undefined;
}

function settingChange(key: string, label: string, from: unknown, to: unknown): SettingsChange {
    const fromText = formatValue(key, from);
    const toText = formatValue(key, to);
    if (fromText !== undefined && toText !== undefined) {
        return { kind: 'setting', label, from: fromText, to: toText };
    }
    return { kind: 'setting', label };
}

function unionKeys(a: object | undefined, b: object | undefined): string[] {
    return [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])];
}

function diffGlobalSettings(original: Settings, current: Settings): SettingsChange[] {
    const changes: SettingsChange[] = [];
    const originalRecord = original as Record<string, unknown>;
    const currentRecord = current as Record<string, unknown>;

    for (const key of unionKeys(original, current)) {
        if (SKIPPED_SETTING_KEYS.has(key) || isEqual(originalRecord[key], currentRecord[key])) {
            continue;
        }
        if (key === 'powerline') {
            const from = (originalRecord[key] ?? {}) as Record<string, unknown>;
            const to = (currentRecord[key] ?? {}) as Record<string, unknown>;
            for (const subKey of unionKeys(from, to)) {
                if (!isEqual(from[subKey], to[subKey])) {
                    changes.push(settingChange(subKey, POWERLINE_LABELS[subKey] ?? `Powerline ${subKey}`, from[subKey], to[subKey]));
                }
            }
            continue;
        }
        changes.push(settingChange(key, SETTING_LABELS[key] ?? key, originalRecord[key], currentRecord[key]));
    }

    return changes;
}

// The options of a widget that differ, named as the editor names them; the
// metadata keys are compared one by one
function changedWidgetOptions(original: WidgetItem, current: WidgetItem): string[] {
    const options: string[] = [];
    const originalRecord = original as Record<string, unknown>;
    const currentRecord = current as Record<string, unknown>;

    for (const key of unionKeys(original, current)) {
        if (key === 'id' || key === 'type' || key === 'metadata' || isEqual(originalRecord[key], currentRecord[key])) {
            continue;
        }
        options.push(WIDGET_OPTION_LABELS[key] ?? key);
    }
    for (const key of unionKeys(original.metadata, current.metadata)) {
        if (original.metadata?.[key] !== current.metadata?.[key]) {
            options.push(METADATA_LABELS[key] ?? key);
        }
    }

    return [...new Set(options)];
}

// Longest common subsequence of two lists, as the pairs of indexes it keeps
function lcsPairs<A, B>(a: A[], b: B[], matches: (x: A, y: B) => boolean): [number, number][] {
    const matched = a.map(x => b.map(y => matches(x, y)));
    const isMatch = (i: number, j: number) => matched[i]?.[j] ?? false;
    const width = b.length + 1;
    const lengths = new Array<number>((a.length + 1) * width).fill(0);
    const lengthAt = (i: number, j: number) => lengths[i * width + j] ?? 0;
    for (let i = a.length - 1; i >= 0; i--) {
        for (let j = b.length - 1; j >= 0; j--) {
            lengths[i * width + j] = isMatch(i, j)
                ? lengthAt(i + 1, j + 1) + 1
                : Math.max(lengthAt(i + 1, j), lengthAt(i, j + 1));
        }
    }

    const pairs: [number, number][] = [];
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
        if (isMatch(i, j)) {
            pairs.push([i, j]);
            i++;
            j++;
        } else if (lengthAt(i + 1, j) >= lengthAt(i, j + 1)) {
            i++;
        } else {
            j++;
        }
    }
    return pairs;
}

interface KeyedWidget {
    key: string;
    widget: WidgetItem;
}

// Ids made unique within a line, so a config with a repeated id still pairs
// each widget with one counterpart
function keyWidgets(widgets: WidgetItem[]): KeyedWidget[] {
    const seen = new Map<string, number>();
    return widgets.map((widget) => {
        const count = seen.get(widget.id) ?? 0;
        seen.set(widget.id, count + 1);
        return { key: `${widget.id}#${count}`, widget };
    });
}

function diffLineWidgets(line: number, original: WidgetItem[], current: WidgetItem[]): SettingsChange[] {
    const changes: SettingsChange[] = [];
    const originalKeyed = keyWidgets(original);
    const currentKeyed = keyWidgets(current);
    const originalByKey = new Map(originalKeyed.map(({ key, widget }) => [key, widget]));
    const currentKeySet = new Set(currentKeyed.map(({ key }) => key));

    for (const { key, widget } of originalKeyed) {
        if (!currentKeySet.has(key)) {
            changes.push({ kind: 'widget-removed', line, widget: `-${key}`, name: getWidgetName(widget) });
        }
    }

    // Widgets kept on the line that are out of order against the rest moved
    const keptOriginal = originalKeyed.map(({ key }) => key).filter(key => currentKeySet.has(key));
    const keptCurrent = currentKeyed.map(({ key }) => key).filter(key => originalByKey.has(key));
    const inOrder = new Set(lcsPairs(keptOriginal, keptCurrent, (a, b) => a === b).map(([index]) => keptOriginal[index]));

    for (const { key, widget } of currentKeyed) {
        const before = originalByKey.get(key);
        if (!before) {
            changes.push({ kind: 'widget-added', line, widget: key, name: getWidgetName(widget) });
            continue;
        }
        if (!inOrder.has(key)) {
            changes.push({ kind: 'widget-moved', line, widget: key, name: getWidgetName(widget) });
        }
        if (isEqual(before, widget)) {
            continue;
        }
        const options = changedWidgetOptions(before, widget);
        if (before.type !== widget.type) {
            changes.push({ kind: 'widget-replaced', line, widget: key, name: getWidgetName(before), newName: getWidgetName(widget), options });
        } else if (options.length > 0) {
            changes.push({ kind: 'widget-changed', line, widget: key, name: getWidgetName(widget), options });
        }
    }

    return changes;
}

// Empty lines are alike, so they pair by position below rather than here
function linesMatch(a: WidgetItem[], b: WidgetItem[]): boolean {
    if (a.length > 0 && isEqual(a, b)) {
        return true;
    }
    const ids = new Set(a.map(widget => widget.id));
    return b.some(widget => ids.has(widget.id));
}

// Lines pair up by the widgets they share (or by being identical and not
// empty), so removing a line in the middle reads as that line removed and not
// as every later line changed. Unpaired lines between two pairs are compared in order, the way a
// line diff shows a changed hunk, and what is left over was added or removed.
function diffLines(original: WidgetItem[][], current: WidgetItem[][]): SettingsChange[] {
    const anchors = lcsPairs(original, current, linesMatch);
    const pairs: [number, number][] = [];
    const removed: number[] = [];
    const added: number[] = [];

    let i = 0;
    let j = 0;
    for (const [anchorI, anchorJ] of [...anchors, [original.length, current.length] as [number, number]]) {
        const gapOriginal = anchorI - i;
        const gapCurrent = anchorJ - j;
        const paired = Math.min(gapOriginal, gapCurrent);
        for (let k = 0; k < gapOriginal; k++) {
            if (k < paired) {
                pairs.push([i + k, j + k]);
            } else {
                removed.push(i + k);
            }
        }
        for (let k = paired; k < gapCurrent; k++) {
            added.push(j + k);
        }
        if (anchorI < original.length) {
            pairs.push([anchorI, anchorJ]);
        }
        i = anchorI + 1;
        j = anchorJ + 1;
    }

    // A line that left one place and turned up in another moved: lines that
    // swap places pair this way, as only one of them can be an anchor
    const changes: SettingsChange[] = [];
    for (const from of [...removed]) {
        const before = original[from] ?? [];
        const to = added.find(index => before.length === 0
            ? (current[index] ?? []).length === 0
            : linesMatch(before, current[index] ?? []));
        if (to === undefined) {
            continue;
        }
        removed.splice(removed.indexOf(from), 1);
        added.splice(added.indexOf(to), 1);
        changes.push({ kind: 'line-moved', from: from + 1, line: to + 1 });
        pairs.push([from, to]);
    }
    for (const index of removed) {
        changes.push({ kind: 'line-removed', line: index + 1, widgetCount: (original[index] ?? []).length });
    }
    for (const index of added) {
        changes.push({ kind: 'line-added', line: index + 1, widgetCount: (current[index] ?? []).length });
    }
    pairs.sort((a, b) => a[1] - b[1]);
    for (const [originalIndex, currentIndex] of pairs) {
        changes.push(...diffLineWidgets(currentIndex + 1, original[originalIndex] ?? [], current[currentIndex] ?? []));
    }

    return changes;
}

export function diffSettings(original: Settings, current: Settings): SettingsChange[] {
    return [
        ...diffLines(original.lines, current.lines),
        ...diffGlobalSettings(original, current)
    ];
}

function plural(count: number, word: string): string {
    return `${count} ${word}${count === 1 ? '' : 's'}`;
}

export function describeSettingsChange(change: SettingsChange): string {
    switch (change.kind) {
        case 'line-added':
            return `Line ${change.line} added (${plural(change.widgetCount, 'widget')})`;
        case 'line-removed':
            return `Line ${change.line} removed (${plural(change.widgetCount, 'widget')})`;
        case 'line-moved':
            return `Line ${change.from} moved to line ${change.line}`;
        case 'widget-added':
            return `Line ${change.line}: ${change.name} added`;
        case 'widget-removed':
            return `Line ${change.line}: ${change.name} removed`;
        case 'widget-moved':
            return `Line ${change.line}: ${change.name} moved`;
        case 'widget-changed':
            return `Line ${change.line}: ${change.name} ${change.options.join(', ')} changed`;
        case 'widget-replaced': {
            const rest = change.options.length > 0 ? `, ${change.options.join(', ')} changed` : '';
            return `Line ${change.line}: ${change.name} replaced by ${change.newName}${rest}`;
        }
        case 'setting':
            return change.from !== undefined && change.to !== undefined
                ? `${change.label}: ${change.from} → ${change.to}`
                : `${change.label} changed`;
    }
}

// One line for the save message: "2 widgets changed on line 1, 1 line added".
// A widget counts once however many of its options changed. Null when there
// is nothing to sum up.
export function summarizeSettingsChanges(changes: SettingsChange[]): string | null {
    const widgetsByLine = new Map<number, Set<string>>();
    let linesAdded = 0;
    let linesRemoved = 0;
    let linesMoved = 0;
    let settings = 0;

    for (const change of changes) {
        switch (change.kind) {
            case 'line-added':
                linesAdded++;
                break;
            case 'line-removed':
                linesRemoved++;
                break;
            case 'line-moved':
                linesMoved++;
                break;
            case 'setting':
                settings++;
                break;
            default: {
                const widgets = widgetsByLine.get(change.line) ?? new Set<string>();
                widgets.add(change.widget);
                widgetsByLine.set(change.line, widgets);
            }
        }
    }

    const parts: string[] = [];
    for (const line of [...widgetsByLine.keys()].sort((a, b) => a - b)) {
        parts.push(`${plural(widgetsByLine.get(line)?.size ?? 0, 'widget')} changed on line ${line}`);
    }
    if (linesAdded > 0) {
        parts.push(`${plural(linesAdded, 'line')} added`);
    }
    if (linesRemoved > 0) {
        parts.push(`${plural(linesRemoved, 'line')} removed`);
    }
    if (linesMoved > 0) {
        parts.push(`${plural(linesMoved, 'line')} moved`);
    }
    if (settings > 0) {
        parts.push(`${plural(settings, 'setting')} changed`);
    }

    return parts.length > 0 ? parts.join(', ') : null;
}
