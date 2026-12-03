import React, { useState } from 'react';

import type {
    WidgetEditorProps,
    WidgetItem
} from '../../types/Widget';
import {
    getPlainInput,
    withVimArrows
} from '../../utils/input-guards';

import {
    Box,
    Text,
    useInput
} from './ink';
import {
    DEFAULT_TEST_FIELDS,
    TEST_FIELDS,
    TEST_FIELD_LABELS,
    TEST_FIELD_SEPARATORS,
    TEST_FIELD_STATES,
    getTestFields,
    setTestFields,
    type FieldEntry,
    type TestFieldState
} from './test-fields';

export interface TestFieldsEditorOptions {
    // The widget's text for a draft item in a state, colored as the status line colors it
    sample: (draft: WidgetItem, state: TestFieldState) => string;
}

const STATE_TITLES: Record<TestFieldState, string> = {
    idle: 'No run going',
    running: 'While a run goes'
};

function cycle<T>(values: readonly T[], current: T, step: number): T {
    const index = values.indexOf(current);
    return values[((index < 0 ? 0 : index) + step + values.length) % values.length] as T;
}

function showSeparator(separator: string): string {
    return separator === '' ? '(none)' : `"${separator}"`;
}

/** The list after one editor key, with the row selected after it; null when the key changes nothing. */
export function applyFieldsKey(fields: FieldEntry[], selected: number, action: 'next' | 'previous' | 'separator' | 'add' | 'delete' | 'up' | 'down'): { fields: FieldEntry[]; selected: number } | null {
    const entry = fields[selected];
    const replace = (next: FieldEntry) => fields.map((item, index) => (index === selected ? next : item));
    switch (action) {
        case 'next':
        case 'previous':
            return entry ? { fields: replace({ ...entry, field: cycle(TEST_FIELDS, entry.field, action === 'next' ? 1 : -1) }), selected } : null;
        case 'separator':
            return entry ? { fields: replace({ ...entry, separator: cycle(TEST_FIELD_SEPARATORS, entry.separator, 1) }), selected } : null;
        case 'add': {
            // A field not in the list yet, after the selected one
            const unused = TEST_FIELDS.find(field => !fields.some(item => item.field === field)) ?? 'layout';
            const at = fields.length === 0 ? 0 : selected + 1;
            return { fields: [...fields.slice(0, at), { field: unused, separator: ' ' }, ...fields.slice(at)], selected: at };
        }
        case 'delete':
            if (!entry) {
                return null;
            }
            return { fields: fields.filter((_, index) => index !== selected), selected: Math.max(0, Math.min(selected, fields.length - 2)) };
        case 'up':
        case 'down': {
            const target = selected + (action === 'up' ? -1 : 1);
            const other = fields[target];
            if (!entry || !other) {
                return null;
            }
            const moved = [...fields];
            moved[target] = entry;
            moved[selected] = other;
            return { fields: moved, selected: target };
        }
    }
}

const TestFieldsEditor: React.FC<WidgetEditorProps & { options: TestFieldsEditorOptions }> = ({ widget, onComplete, onCancel, options }) => {
    const [draft, setDraft] = useState(widget);
    const [state, setState] = useState<TestFieldState>('idle');
    const [selected, setSelected] = useState(0);
    const fields = getTestFields(draft, state);

    const apply = (action: Parameters<typeof applyFieldsKey>[2]) => {
        const result = applyFieldsKey(fields, selected, action);
        if (result) {
            setDraft(setTestFields(draft, state, result.fields));
            setSelected(result.selected);
        }
    };

    useInput((input, rawKey) => {
        const key = withVimArrows(input, rawKey, 'vertical');
        const shortcut = getPlainInput(input, rawKey);
        if (key.return) {
            onComplete(draft);
        } else if (key.escape) {
            onCancel();
        } else if (key.tab) {
            setState(cycle(TEST_FIELD_STATES, state, 1));
            setSelected(0);
        } else if (key.upArrow || key.downArrow) {
            if (fields.length > 0) {
                setSelected((selected + (key.downArrow ? 1 : fields.length - 1)) % fields.length);
            }
        } else if (key.leftArrow || key.rightArrow) {
            apply(key.rightArrow ? 'next' : 'previous');
        } else if (shortcut === 's') {
            apply('separator');
        } else if (shortcut === 'a') {
            apply('add');
        } else if (shortcut === 'd') {
            apply('delete');
        } else if (shortcut === '[' || shortcut === ']') {
            apply(shortcut === '[' ? 'up' : 'down');
        } else if (shortcut === 'r') {
            setDraft(setTestFields(draft, state, DEFAULT_TEST_FIELDS[state]));
            setSelected(0);
        }
    });

    return (
        <Box flexDirection='column'>
            <Text bold>Test Progress: fields</Text>
            <Text dimColor>↑↓ select, ←→ field, (s)eparator, (a)dd, (d)elete, [ ] move, Tab idle/running, (r)eset, Enter save, ESC cancel</Text>
            {TEST_FIELD_STATES.map(name => (
                <Box key={name} marginTop={1} flexDirection='column'>
                    <Text bold={name === state} dimColor={name !== state}>{`${name === state ? '▶ ' : '  '}${STATE_TITLES[name]}: ${options.sample(draft, name)}`}</Text>
                    {name === state && (fields.length === 0
                        ? <Text dimColor>    (no fields: the widget shows nothing; (a) adds one)</Text>
                        : fields.map((entry, index) => (
                            <Text key={`${entry.field}-${index}`} color={index === selected ? 'green' : undefined}>
                                {`    ${index === selected ? '▶ ' : '  '}${entry.field.padEnd(9)}`}
                                <Text dimColor>{`${TEST_FIELD_LABELS[entry.field].padEnd(22)}${index < fields.length - 1 ? `then ${showSeparator(entry.separator)}` : ''}`}</Text>
                            </Text>
                        )))}
                </Box>
            ))}
            <Box marginTop={1}>
                <Text dimColor>A field with nothing to show drops out with its separator. l, t, b, w, n and s in the line editor set the layout, time and bar formats; p their colors.</Text>
            </Box>
        </Box>
    );
};

export function renderTestFieldsEditor(props: WidgetEditorProps, options: TestFieldsEditorOptions): React.ReactElement {
    return <TestFieldsEditor {...props} options={options} />;
}
