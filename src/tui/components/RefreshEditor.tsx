import {
    Box,
    Text,
    useInput
} from 'ink';
import React, { useState } from 'react';

import type {
    CustomKeybind,
    WidgetItem
} from '../../types/Widget';
import { shouldInsertInput } from '../../utils/input-guards';
import {
    MAX_REFRESH_SECONDS,
    MIN_REFRESH_SECONDS,
    getWidgetRefreshSeconds,
    parseRefreshSeconds,
    setWidgetRefreshSeconds
} from '../../utils/widget-refresh';

export const EDIT_REFRESH_ACTION = 'edit-refresh';

const REFRESH_KEYBIND: CustomKeybind = { key: 'R', label: '(R)efresh…', action: EDIT_REFRESH_ACTION };

export function getRefreshKeybind(): CustomKeybind {
    return REFRESH_KEYBIND;
}

/** The widget with the typed interval; an empty field follows the global one. */
export function applyRefreshInput(widget: WidgetItem, value: string): WidgetItem | null {
    if (value === '') {
        return setWidgetRefreshSeconds(widget, null);
    }
    const seconds = parseRefreshSeconds(value);
    return seconds === null ? null : setWidgetRefreshSeconds(widget, seconds);
}

export interface RefreshEditorProps {
    widget: WidgetItem;
    // ccstatusline's own interval, which the widget follows without one of its own
    globalSeconds: number | undefined;
    onComplete: (updatedWidget: WidgetItem) => void;
    onCancel: () => void;
}

export const RefreshEditor: React.FC<RefreshEditorProps> = ({ widget, globalSeconds, onComplete, onCancel }) => {
    const [value, setValue] = useState(() => {
        const seconds = getWidgetRefreshSeconds(widget);
        return seconds === null ? '' : String(seconds);
    });
    const [error, setError] = useState<string | null>(null);

    useInput((input, key) => {
        if (key.return) {
            const updated = applyRefreshInput(widget, value);
            if (updated) {
                onComplete(updated);
            } else {
                setError(`Enter whole seconds from ${MIN_REFRESH_SECONDS} to ${MAX_REFRESH_SECONDS}, or leave it empty`);
            }
        } else if (key.escape) {
            onCancel();
        } else if (key.backspace || key.delete) {
            setValue(previous => previous.slice(0, -1));
            setError(null);
        } else if (shouldInsertInput(input, key) && /^\d+$/.test(input)) {
            setValue(previous => `${previous}${input}`.slice(0, 4));
            setError(null);
        }
    });

    const follows = globalSeconds === undefined ? 'every draw' : `every ${globalSeconds}s, the global interval`;
    return (
        <Box flexDirection='column'>
            <Text bold>Refresh interval</Text>
            <Text dimColor>How often this widget renders again, in seconds. Between renders it shows its last output.</Text>
            <Text dimColor>{`Empty: ${follows}. Claude Code draws as often as the shortest interval asks.`}</Text>
            <Box marginTop={1}>
                <Text>
                    {'Seconds: '}
                    <Text color='cyan'>{value === '' ? '(global)' : value}</Text>
                </Text>
            </Box>
            {error && <Text color='red'>{error}</Text>}
            <Text dimColor>Enter save, Backspace delete, ESC cancel</Text>
        </Box>
    );
};
