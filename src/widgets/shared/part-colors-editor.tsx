import type { Key } from 'ink';
import React, { useState } from 'react';

import { getColorLevelString } from '../../types/ColorLevel';
import type {
    WidgetEditorProps,
    WidgetItem
} from '../../types/Widget';
import {
    getAvailableColorsForUI,
    getColorAnsiCode,
    getColorDisplayName
} from '../../utils/colors';
import {
    getPlainInput,
    shouldInsertInput,
    withVimArrows
} from '../../utils/input-guards';

import { parseCustomColor } from './effort-style';
import {
    Box,
    Text,
    useInput
} from './ink';
import {
    getPartColor,
    isPartColorsEnabled,
    resetPartColors,
    setPartColor,
    setPartColorsEnabled,
    type ColorPart
} from './part-colors';

const NAMED_COLORS = getAvailableColorsForUI().map(color => color.value).filter(value => value !== '');
// null, the widget's color, leads the cycle
const COLOR_CYCLE: (string | null)[] = [null, ...NAMED_COLORS];

function cycleColor(current: string | null, direction: 1 | -1): string | null {
    const index = COLOR_CYCLE.indexOf(current);
    if (index === -1) {
        // A custom color: start from either end of the list
        return COLOR_CYCLE[direction === 1 ? 0 : COLOR_CYCLE.length - 1] ?? null;
    }
    return COLOR_CYCLE[(index + direction + COLOR_CYCLE.length) % COLOR_CYCLE.length] ?? null;
}

function getColorLabel(color: string | null): string {
    if (color === null) {
        return 'Widget color';
    }
    if (color.startsWith('ansi256:')) {
        return `ANSI ${color.substring(8)}`;
    }
    if (color.startsWith('hex:')) {
        return `#${color.substring(4).toUpperCase()}`;
    }
    return getColorDisplayName(color);
}

export interface PartColorsEditorOptions {
    title: string;
    parts: ColorPart[];
    // The widget's text for a draft item, colored as the status line colors it
    sample: (draft: WidgetItem) => string;
}

const PartColorsEditor: React.FC<WidgetEditorProps & { options: PartColorsEditorOptions }> = ({ widget, onComplete, onCancel, settings, options }) => {
    const [draft, setDraft] = useState(widget);
    const [selectedIndex, setSelectedIndex] = useState(0);
    const [customInput, setCustomInput] = useState<string | null>(null);
    const [customError, setCustomError] = useState(false);

    const parts = options.parts;
    const selectedPart = parts[selectedIndex];
    const enabled = isPartColorsEnabled(draft);
    const colorLevel = getColorLevelString(settings?.colorLevel);
    const colorsDisabled = settings?.colorLevel === 0;

    const closeCustomInput = () => {
        setCustomInput(null);
        setCustomError(false);
    };

    const handleCustomInput = (text: string, input: string, key: Key) => {
        if (key.escape) {
            closeCustomInput();
        } else if (key.return) {
            const color = parseCustomColor(text);
            if (color && selectedPart) {
                setDraft(setPartColor(draft, selectedPart, color));
                closeCustomInput();
            } else {
                setCustomError(true);
            }
        } else if (key.backspace || key.delete) {
            setCustomInput(text.slice(0, -1));
        } else if (shouldInsertInput(input, key)) {
            setCustomInput(text + input);
            setCustomError(false);
        }
    };

    useInput((input, rawKey) => {
        if (customInput !== null) {
            handleCustomInput(customInput, input, rawKey);
            return;
        }

        const key = withVimArrows(input, rawKey);
        const shortcut = getPlainInput(input, key);

        if (key.return) {
            onComplete(draft);
        } else if (key.escape) {
            onCancel();
        } else if (key.upArrow || key.downArrow) {
            const delta = key.downArrow ? 1 : -1;
            setSelectedIndex((selectedIndex + delta + parts.length) % parts.length);
        } else if ((key.leftArrow || key.rightArrow) && selectedPart) {
            const current = getPartColor(draft, selectedPart);
            setDraft(setPartColor(draft, selectedPart, cycleColor(current, key.rightArrow ? 1 : -1)));
        } else if (shortcut === ' ') {
            setDraft(setPartColorsEnabled(draft, !enabled));
        } else if (shortcut === 'x' && selectedPart) {
            setCustomInput('');
            setCustomError(false);
        } else if (shortcut === 'd') {
            setDraft(resetPartColors(draft, parts));
        }
    });

    return (
        <Box flexDirection='column'>
            <Text bold>{`${options.title}: part colors`}</Text>
            <Text dimColor>↑↓ select, ←→ change color, Space on/off, (x) custom color, (d)efaults, Enter save, ESC cancel</Text>
            <Box marginTop={1}>
                <Text>Sample: </Text>
                <Text>{options.sample(draft)}</Text>
            </Box>
            <Box marginTop={1}>
                <Text>Part colors: </Text>
                <Text color={enabled ? 'green' : 'red'}>{enabled ? 'On' : 'Off'}</Text>
                {!enabled && <Text dimColor>  (Space to turn on; the widget uses its single color until then)</Text>}
            </Box>
            {customInput !== null && selectedPart && (
                <Box marginTop={1} flexDirection='column'>
                    <Box>
                        <Text>{`Custom color for ${selectedPart.label} (#RRGGBB or 0-255): `}</Text>
                        <Text color='cyan'>{customInput}</Text>
                    </Box>
                    {customError && <Text color='red'>Not a color. Use #RRGGBB, or a number from 0 to 255.</Text>}
                </Box>
            )}
            <Box marginTop={1} flexDirection='column'>
                {parts.map((part, index) => {
                    const isSelected = index === selectedIndex;
                    const color = getPartColor(draft, part);
                    const label = getColorLabel(color);
                    const code = colorsDisabled || color === null ? '' : getColorAnsiCode(color, colorLevel);
                    return (
                        <Box key={part.key} flexDirection='row' flexWrap='nowrap'>
                            <Box width={3}>
                                <Text color={isSelected ? 'green' : undefined}>{isSelected ? '▶ ' : '  '}</Text>
                            </Box>
                            <Box width={14}>
                                <Text color={isSelected ? 'green' : undefined} dimColor={!enabled && !isSelected}>{part.label}</Text>
                            </Box>
                            <Text dimColor={!enabled}>{code ? `${code}${label}\x1b[39m` : label}</Text>
                        </Box>
                    );
                })}
            </Box>
        </Box>
    );
};

export function renderPartColorsEditor(props: WidgetEditorProps, options: PartColorsEditorOptions): React.ReactElement {
    return <PartColorsEditor {...props} options={options} />;
}
