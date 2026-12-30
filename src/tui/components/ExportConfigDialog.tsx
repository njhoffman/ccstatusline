import {
    Box,
    Text,
    useInput
} from 'ink';
import * as os from 'node:os';
import * as path from 'node:path';
import React from 'react';

import { useTextCursor } from '../../widgets/shared/text-cursor';

interface ExportConfigDialogProps {
    onExport: (filePath: string) => void;
    onCancel: () => void;
    // The path to start from, such as the one typed before an overwrite was declined
    initialPath?: string;
}

const DEFAULT_EXPORT_PATH = path.join(os.homedir(), 'ccstatusline-config.json');

export function ExportConfigDialog({ onExport, onCancel, initialPath = DEFAULT_EXPORT_PATH }: ExportConfigDialogProps): React.JSX.Element {
    const { getText, display, handleInput } = useTextCursor(initialPath);

    useInput((input, key) => {
        if (key.return) {
            onExport(getText());
        } else if (key.escape) {
            onCancel();
        } else {
            handleInput(input, key);
        }
    });

    return (
        <Box flexDirection='column'>
            <Text bold>Export Config</Text>
            <Text dimColor>Enter the file path to export your configuration to:</Text>
            <Box marginTop={1}>
                <Text>{`Path: ${display}`}</Text>
            </Box>
            <Box marginTop={1}>
                <Text dimColor>←→ move cursor, Ctrl+←→ jump to start/end, Enter to confirm, Escape to cancel</Text>
            </Box>
        </Box>
    );
}
