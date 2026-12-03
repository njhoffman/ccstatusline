import React, { useState } from 'react';

import type {
    WidgetEditorProps,
    WidgetItem
} from '../../types/Widget';
import { shouldInsertInput } from '../../utils/input-guards';

import { BlinkingCursor } from './BlinkingCursor';
import {
    Box,
    Text,
    useInput
} from './ink';

export interface NumberEditorOptions {
    prompt: string;
    min: number;
    max: number;
    get: (item: WidgetItem) => number;
    // Given a value already clamped to min..max, or null for an empty field
    set: (item: WidgetItem, value: number | null) => WidgetItem;
    hint?: string;
}

const NumberEditor: React.FC<WidgetEditorProps & { options: NumberEditorOptions }> = ({ widget, onComplete, onCancel, options }) => {
    const [text, setText] = useState(options.get(widget).toString());
    // The value shown at first is replaced by the first digit typed, as a
    // selected field would be; Backspace edits it instead
    const [fresh, setFresh] = useState(true);

    useInput((input, key) => {
        if (key.return) {
            const parsed = Number.parseInt(text, 10);
            const value = Number.isFinite(parsed)
                ? Math.min(options.max, Math.max(options.min, parsed))
                : null;
            onComplete(options.set(widget, value));
        } else if (key.escape) {
            onCancel();
        } else if (key.backspace || key.delete) {
            setText(text.slice(0, -1));
            setFresh(false);
        } else if (shouldInsertInput(input, key) && /^\d+$/.test(input)) {
            setText(fresh ? input : text + input);
            setFresh(false);
        }
    });

    return (
        <Box flexDirection='column'>
            <Box>
                <Text>{`${options.prompt} (${options.min}-${options.max}): `}</Text>
                <Text inverse={fresh && text.length > 0}>{text}</Text>
                <BlinkingCursor>{' '}</BlinkingCursor>
            </Box>
            <Text dimColor>{options.hint ?? 'Press Enter to save, ESC to cancel.'}</Text>
        </Box>
    );
};

export function renderNumberEditor(props: WidgetEditorProps, options: NumberEditorOptions): React.ReactElement {
    return <NumberEditor {...props} options={options} />;
}
