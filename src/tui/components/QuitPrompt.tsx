import {
    Box,
    Text,
    useInput
} from 'ink';
import React from 'react';

import {
    List,
    type ListEntry
} from './List';

export type QuitPromptAction = 'save' | 'exit' | 'cancel';

export interface QuitPromptProps {
    onSelect: (action: QuitPromptAction) => void;
    // The unsaved changes, one per row (see utils/settings-diff.ts)
    changes?: string[];
}

// The most rows of changes listed; past it the last row counts the rest
export const MAX_QUIT_CHANGE_ROWS = 8;

export function limitChangeRows(changes: string[], maxRows = MAX_QUIT_CHANGE_ROWS): { shown: string[]; hidden: number } {
    if (changes.length <= maxRows) {
        return { shown: changes, hidden: 0 };
    }
    const shown = changes.slice(0, Math.max(0, maxRows - 1));
    return { shown, hidden: changes.length - shown.length };
}

const QUIT_OPTIONS: ListEntry<QuitPromptAction>[] = [
    { label: '💾 Save & Exit', value: 'save' },
    { label: '❌ Exit without saving', value: 'exit' },
    { label: '← Keep editing', value: 'cancel' }
];

export const QuitPrompt: React.FC<QuitPromptProps> = ({ onSelect, changes = [] }) => {
    const { shown, hidden } = limitChangeRows(changes);

    useInput((_, key) => {
        if (key.escape) {
            onSelect('cancel');
        }
    });

    return (
        <Box flexDirection='column'>
            <Text bold>You have unsaved changes</Text>
            {changes.length > 0 && (
                <Box flexDirection='column' marginTop={1}>
                    {shown.map((row, index) => (
                        <Text key={index}>{`  - ${row}`}</Text>
                    ))}
                    {hidden > 0 && <Text dimColor>{`    and ${hidden} more`}</Text>}
                </Box>
            )}
            <List
                items={QUIT_OPTIONS}
                marginTop={1}
                color='cyan'
                onSelect={(action) => {
                    if (action !== 'back') {
                        onSelect(action);
                    }
                }}
            />
        </Box>
    );
};
