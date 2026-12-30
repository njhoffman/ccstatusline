import type { WidgetItem } from '../../types/Widget';

import { removeMetadataKeys } from './metadata';

// Test Progress shows one list of fields while no run goes (idle) and another
// while one runs. Each field carries the separator that follows it; a field
// with nothing to show drops out with its separator, so the separator after
// the last field shown before it joins the next one.

export const TEST_FIELDS = [
    'notify',
    'layout',
    'tasks',
    'bar',
    'progress',
    'passed',
    'failed',
    'skipped',
    'total',
    'percent',
    'result',
    'age'
] as const;
export type TestField = typeof TEST_FIELDS[number];

export const TEST_FIELD_LABELS: Record<TestField, string> = {
    notify: 'notifications (off, tests, all)',
    layout: 'layout (right, pane right)',
    tasks: 'running tasks, else ended ones',
    bar: 'progress bar',
    progress: 'done/total',
    passed: '✓ passed',
    failed: '✗ failed',
    skipped: 'skipped',
    total: 'total tests',
    percent: 'percent done',
    result: 'result (✓N or ✗N)',
    age: 'time since the run'
};

export type TestFieldState = 'idle' | 'running';
export const TEST_FIELD_STATES: readonly TestFieldState[] = ['idle', 'running'];

export interface FieldEntry {
    field: TestField;
    // Shown after the field when another field follows it
    separator: string;
}

export const TEST_FIELD_SEPARATORS = [' ', ' · ', ' | ', ' / ', ' • ', ' * ', ', ', ''];

const DOT = ' · ';

// The fields as the widget showed them before field lists: the layout, the
// run (a bar and its counts) and the time since, the parts set apart by dots
export const DEFAULT_TEST_FIELDS: Record<TestFieldState, FieldEntry[]> = {
    idle: [
        { field: 'layout', separator: DOT },
        { field: 'bar', separator: ' ' },
        { field: 'result', separator: DOT },
        { field: 'age', separator: '' }
    ],
    running: [
        { field: 'layout', separator: DOT },
        { field: 'bar', separator: ' ' },
        { field: 'progress', separator: ' ' },
        { field: 'failed', separator: '' }
    ]
};

const METADATA_KEYS: Record<TestFieldState, string> = {
    idle: 'idleFields',
    running: 'runningFields'
};

export function isTestField(value: unknown): value is TestField {
    return typeof value === 'string' && (TEST_FIELDS as readonly string[]).includes(value);
}

function parseFields(value: string | undefined): FieldEntry[] | null {
    if (value === undefined) {
        return null;
    }
    try {
        const parsed: unknown = JSON.parse(value);
        if (!Array.isArray(parsed)) {
            return null;
        }
        const entries: FieldEntry[] = [];
        for (const entry of parsed) {
            if (Array.isArray(entry) && isTestField(entry[0])) {
                entries.push({ field: entry[0], separator: typeof entry[1] === 'string' ? entry[1] : ' ' });
            }
        }
        return entries;
    } catch {
        return null;
    }
}

/** The state's field list: the item's own, else the default. */
export function getTestFields(item: WidgetItem, state: TestFieldState): FieldEntry[] {
    return parseFields(item.metadata?.[METADATA_KEYS[state]]) ?? DEFAULT_TEST_FIELDS[state];
}

export function hasCustomTestFields(item: WidgetItem, state: TestFieldState): boolean {
    return parseFields(item.metadata?.[METADATA_KEYS[state]]) !== null;
}

function serializeFields(fields: FieldEntry[]): string {
    return JSON.stringify(fields.map(entry => [entry.field, entry.separator]));
}

/** The item with the state's field list stored; the default list is left out. */
export function setTestFields(item: WidgetItem, state: TestFieldState, fields: FieldEntry[]): WidgetItem {
    const key = METADATA_KEYS[state];
    const cleaned = removeMetadataKeys(item, [key]);
    const value = serializeFields(fields);
    if (value === serializeFields(DEFAULT_TEST_FIELDS[state])) {
        return cleaned;
    }
    return { ...cleaned, metadata: { ...cleaned.metadata, [key]: value } };
}

/**
 * The shown fields joined: each by the separator of the shown field before it.
 * render gives a field's text, or null when it has nothing to show.
 */
export function joinTestFields(fields: FieldEntry[], render: (field: TestField) => string | null): string {
    let output = '';
    let pendingSeparator: string | null = null;
    for (const entry of fields) {
        const text = render(entry.field);
        if (text === null || text === '') {
            continue;
        }
        if (pendingSeparator !== null) {
            output += pendingSeparator;
        }
        output += text;
        pendingSeparator = entry.separator;
    }
    return output;
}

/** A short description of a field list: layout · bar result · age. */
export function describeTestFields(fields: FieldEntry[]): string {
    return fields.map((entry, index) => (index < fields.length - 1 ? `${entry.field}${entry.separator || '+'}` : entry.field)).join('');
}
