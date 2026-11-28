import {
    Box,
    Text,
    useInput
} from 'ink';
import React, { useState } from 'react';

import type { Settings } from '../../types/Settings';
import {
    getPlainInput,
    shouldInsertInput,
    withVimArrows
} from '../../utils/input-guards';
import { BlinkingCursor } from '../../widgets/shared/BlinkingCursor';

import { getPowerlinePresets } from './powerline-presets';

export type EditorMode = 'separator' | 'startCap' | 'endCap';

const LEFT_FACING_CHARS = new Set([
    '\uE0B2', '\uE0B3', '\uE0B6', '\uE0B7',
    '\uE0BE', '\uE0BA', '\uE0C2', '\uE0C3', '\uE0CA', '\uE0C6',
    '\u{1FB8C}'
]);

export interface PowerlineSeparatorEditorProps {
    settings: Settings;
    mode: EditorMode;
    onUpdate: (settings: Settings) => void;
    onBack: () => void;
}

export const PowerlineSeparatorEditor: React.FC<PowerlineSeparatorEditorProps> = ({
    settings,
    mode,
    onUpdate,
    onBack
}) => {
    const powerlineConfig = settings.powerline;

    // Get the appropriate array based on mode
    const getItems = () => {
        switch (mode) {
            case 'separator':
                return powerlineConfig.separators;
            case 'startCap':
                return powerlineConfig.startCaps;
            case 'endCap':
                return powerlineConfig.endCaps;
        }
    };

    const separators = getItems();
    // One entry per separator: the saved list can be shorter (its default is [false]),
    // and writing past its end would leave holes that save as null and fail to load
    const invertBgs = mode === 'separator'
        ? separators.map((_, i) => powerlineConfig.separatorInvertBackground[i] ?? false)
        : [];

    const [selectedIndex, setSelectedIndex] = useState(0);
    const [hexInputMode, setHexInputMode] = useState(false);
    const [hexInput, setHexInput] = useState('');
    const [cursorPos, setCursorPos] = useState(0);

    const presetSeparators = getPowerlinePresets(mode);

    const getSeparatorDisplay = (char: string, index: number): string => {
        const preset = presetSeparators.find(p => p.char === char);
        const invertBg = invertBgs[index] ?? false;
        if (preset) {
            // Show inversion status for all separators in separator mode
            const inversionText = mode === 'separator' && invertBg ? ' [Inverted]' : '';
            return `${preset.char} - ${preset.name}${inversionText}`;
        }
        const codePoint = char.codePointAt(0) ?? 0;
        const hexCode = codePoint.toString(16).toUpperCase().padStart(4, '0');
        return `${char} - Custom (U+${hexCode})${invertBg ? ' [Inverted]' : ''}`;
    };

    const updateSeparators = (newSeparators: string[], newInvertBgs?: boolean[]) => {
        const updatedPowerline = { ...powerlineConfig };

        switch (mode) {
            case 'separator':
                updatedPowerline.separators = newSeparators;
                updatedPowerline.separatorInvertBackground = newInvertBgs ?? newSeparators.map((_, i) => invertBgs[i] ?? false);
                break;
            case 'startCap':
                updatedPowerline.startCaps = newSeparators;
                break;
            case 'endCap':
                updatedPowerline.endCaps = newSeparators;
                break;
        }

        onUpdate({
            ...settings,
            powerline: updatedPowerline
        });
    };

    useInput((input, key) => {
        const shortcut = getPlainInput(input, key);
        if (hexInputMode) {
            // Hex input mode
            if (key.escape) {
                setHexInputMode(false);
                setHexInput('');
                setCursorPos(0);
            } else if (key.return) {
                if (hexInput.length >= 4 && hexInput.length <= 6) {
                    const codePoint = Number.parseInt(hexInput, 16);
                    if (codePoint >= 0 && codePoint <= 0x10FFFF) {
                        const char = String.fromCodePoint(codePoint);
                        const newSeparators = [...separators];
                        if (separators.length === 0) {
                            // Add new item if list is empty
                            newSeparators.push(char);
                        } else {
                            newSeparators[selectedIndex] = char;
                        }
                        // A preset glyph gets the inversion ← → gives it, so a left-facing one
                        // is inverted. A custom code point's direction is unknown, so its
                        // slot keeps its inversion and (t) changes it
                        let newInvertBgs: boolean[] | undefined;
                        if (mode === 'separator' && presetSeparators.some(p => p.char === char)) {
                            newInvertBgs = newSeparators.map((_, i) => invertBgs[i] ?? false);
                            newInvertBgs[separators.length === 0 ? 0 : selectedIndex] = char === '\uE0B2' || char === '\uE0B6';
                        }
                        updateSeparators(newSeparators, newInvertBgs);
                        setHexInputMode(false);
                        setHexInput('');
                        setCursorPos(0);
                    }
                }
            } else if (key.backspace && cursorPos > 0) {
                setHexInput(hexInput.slice(0, cursorPos - 1) + hexInput.slice(cursorPos));
                setCursorPos(cursorPos - 1);
            } else if (shouldInsertInput(input, key) && /[0-9a-fA-F]/.test(input) && hexInput.length < 6) {
                setHexInput(hexInput.slice(0, cursorPos) + input.toUpperCase() + hexInput.slice(cursorPos));
                setCursorPos(cursorPos + 1);
            }
        } else {
            // Normal mode
            const navKey = withVimArrows(input, key);
            if (key.escape) {
                onBack();
            } else if (navKey.upArrow && separators.length > 0) {
                setSelectedIndex(selectedIndex - 1 < 0 ? separators.length - 1 : selectedIndex - 1);
            } else if (navKey.downArrow && separators.length > 0) {
                setSelectedIndex(selectedIndex + 1 > separators.length - 1 ? 0 : selectedIndex + 1);
            } else if ((navKey.leftArrow || navKey.rightArrow) && separators.length > 0) {
                // Cycle through preset separators
                const currentChar = separators[selectedIndex] ?? '\uE0B0';
                const currentPresetIndex = presetSeparators.findIndex(p => p.char === currentChar);
                const newSeparators = [...separators];
                const newInvertBgs = mode === 'separator' ? [...invertBgs] : [];

                let newIndex;
                if (currentPresetIndex !== -1) {
                    // It's a preset, cycle to next/prev preset
                    if (navKey.rightArrow) {
                        newIndex = (currentPresetIndex + 1) % presetSeparators.length;
                    } else {
                        newIndex = currentPresetIndex === 0 ? presetSeparators.length - 1 : currentPresetIndex - 1;
                    }
                } else {
                    // It's a custom separator, cycle to first or last preset
                    if (navKey.rightArrow) {
                        newIndex = 0; // Go to first preset
                    } else {
                        newIndex = presetSeparators.length - 1; // Go to last preset
                    }
                }

                const newChar = presetSeparators[newIndex]?.char ?? presetSeparators[0]?.char ?? '\uE0B0';
                newSeparators[selectedIndex] = newChar;

                // Auto-set inversion for left-facing separators
                if (mode === 'separator') {
                    const isLeftFacing = LEFT_FACING_CHARS.has(newChar);
                    newInvertBgs[selectedIndex] = isLeftFacing;
                }

                updateSeparators(newSeparators, mode === 'separator' ? newInvertBgs : undefined);
            } else if (shortcut === 'a' || shortcut === 'A') {
                // Add after current
                const newSeparators = [...separators];
                const newInvertBgs = mode === 'separator' ? [...invertBgs] : [];
                const defaultChar = presetSeparators[0]?.char ?? '\uE0B0';
                const isLeftFacing = LEFT_FACING_CHARS.has(defaultChar);
                if (separators.length === 0) {
                    // If empty, just add at the beginning
                    newSeparators.push(defaultChar);
                    if (mode === 'separator') {
                        newInvertBgs.push(isLeftFacing);
                    }
                    updateSeparators(newSeparators, newInvertBgs);
                    setSelectedIndex(0);
                } else {
                    // Add after current selected item
                    newSeparators.splice(selectedIndex + 1, 0, defaultChar);
                    if (mode === 'separator') {
                        newInvertBgs.splice(selectedIndex + 1, 0, isLeftFacing);
                    }
                    updateSeparators(newSeparators, newInvertBgs);
                    setSelectedIndex(selectedIndex + 1);
                }
            } else if (shortcut === 'i' || shortcut === 'I') {
                // Insert before current
                const newSeparators = [...separators];
                const newInvertBgs = mode === 'separator' ? [...invertBgs] : [];
                const defaultChar = presetSeparators[0]?.char ?? '\uE0B0';
                const isLeftFacing = LEFT_FACING_CHARS.has(defaultChar);
                if (separators.length === 0) {
                    // If empty, just add at the beginning
                    newSeparators.push(defaultChar);
                    if (mode === 'separator') {
                        newInvertBgs.push(isLeftFacing);
                    }
                    updateSeparators(newSeparators, newInvertBgs);
                    setSelectedIndex(0);
                } else {
                    // Insert before current selected item
                    newSeparators.splice(selectedIndex, 0, defaultChar);
                    if (mode === 'separator') {
                        newInvertBgs.splice(selectedIndex, 0, isLeftFacing);
                    }
                    updateSeparators(newSeparators, newInvertBgs);
                    // Keep selection on the newly inserted item (which is now at selectedIndex)
                }
            } else if ((shortcut === 'd' || shortcut === 'D') && (mode !== 'separator' || separators.length > 1)) {
                // Delete current (min 1 for separator, no min for caps)
                const newSeparators = separators.filter((_, i) => i !== selectedIndex);
                const newInvertBgs = mode === 'separator' ? invertBgs.filter((_, i) => i !== selectedIndex) : [];
                updateSeparators(newSeparators, newInvertBgs);
                setSelectedIndex(Math.min(selectedIndex, Math.max(0, newSeparators.length - 1)));
            } else if (shortcut === 'c' || shortcut === 'C') {
                // Clear all
                if (mode === 'separator') {
                    // Reset to default right-facing separator with no inversion
                    updateSeparators(['\uE0B0'], [false]);
                } else {
                    updateSeparators([]);
                }
                setSelectedIndex(0);
            } else if (shortcut === 'x' || shortcut === 'X') {
                // Enter hex input mode
                setHexInputMode(true);
                setHexInput('');
                setCursorPos(0);
            } else if ((shortcut === 't' || shortcut === 'T') && mode === 'separator') {
                // Toggle background inversion (for all separators in separator mode)
                const newInvertBgs = [...invertBgs];
                newInvertBgs[selectedIndex] = !(newInvertBgs[selectedIndex] ?? false);
                updateSeparators(separators, newInvertBgs);
            }
        }
    });

    const getTitle = () => {
        switch (mode) {
            case 'separator':
                return 'Powerline Separator Configuration';
            case 'startCap':
                return 'Powerline Start Cap Configuration';
            case 'endCap':
                return 'Powerline End Cap Configuration';
        }
    };

    const canDelete = mode !== 'separator' || separators.length > 1;

    return (
        <Box flexDirection='column'>
            <Text bold>{getTitle()}</Text>

            {hexInputMode ? (
                <Box marginTop={2} flexDirection='column'>
                    <Text>
                        Enter hex code (4-6 digits) for
                        {' '}
                        {mode === 'separator' ? 'separator' : 'cap'}
                        {separators.length > 0 ? ` ${selectedIndex + 1}` : ''}
                        :
                    </Text>
                    <Text>
                        U+
                        {hexInput.slice(0, cursorPos)}
                        <BlinkingCursor>{hexInput[cursorPos] ?? '_'}</BlinkingCursor>
                        {hexInput.slice(cursorPos + 1)}
                        {hexInput.length < 6 && hexInput.length === cursorPos && <Text dimColor>{'_'.repeat(6 - hexInput.length - 1)}</Text>}
                    </Text>
                    <Text dimColor>Enter 4-6 hex digits (0-9, A-F) for a Unicode code point, then press Enter. ESC to cancel.</Text>
                    <Text dimColor>Examples: E0B0 (powerline), 1F984 (🦄), 2764 (❤)</Text>
                </Box>
            ) : (
                <>
                    <Box>
                        <Text dimColor>
                            {`↑↓/jk select, ←→/hl cycle, (a)dd, (i)nsert${canDelete ? ', (d)elete' : ''}, (c)lear, he(x)${mode === 'separator' ? ', (t)oggle invert' : ''}, ESC back`}
                        </Text>
                    </Box>

                    <Box marginTop={2} flexDirection='column'>
                        {separators.length > 0 ? (
                            separators.map((sep, index) => (
                                <Box key={index}>
                                    <Text color={index === selectedIndex ? 'green' : undefined}>
                                        {index === selectedIndex ? '▶  ' : '   '}
                                        {`${index + 1}: ${getSeparatorDisplay(sep, index)}`}
                                    </Text>
                                </Box>
                            ))
                        ) : (
                            <Text dimColor>(none configured - press 'a' to add)</Text>
                        )}
                    </Box>
                </>
            )}
        </Box>
    );
};
