import {
    Box,
    Text,
    useInput
} from 'ink';
import React, { useState } from 'react';

import type { ColorLevelString } from '../../types/ColorLevel';
import type {
    CustomKeybind,
    ThresholdStop,
    WidgetItem
} from '../../types/Widget';
import {
    getColorAnsiCode,
    getNamedColorNames
} from '../../utils/colors';
import {
    shouldInsertInput,
    withVimArrows
} from '../../utils/input-guards';
import {
    getItemThresholds,
    isThresholdBlend,
    resolveThresholdColor,
    setItemThresholds
} from '../../utils/threshold-colors';

export const EDIT_THRESHOLDS_ACTION = 'edit-thresholds';

const THRESHOLDS_KEYBIND: CustomKeybind = { key: 'T', label: '(T)hresholds…', action: EDIT_THRESHOLDS_ACTION };

export function getThresholdKeybind(): CustomKeybind {
    return THRESHOLDS_KEYBIND;
}

// A stop being edited: its value is kept as typed until saved
export interface StopDraft {
    value: string;
    color: string;
}

export interface ThresholdDraft {
    stops: StopDraft[];
    blend: boolean;
}

export function toThresholdDraft(stops: ThresholdStop[], blend: boolean): ThresholdDraft {
    return { stops: stops.map(stop => ({ value: String(stop.value), color: stop.color })), blend };
}

/** The draft's stops with a number for a value, sorted; the rest are dropped. */
export function readDraftStops(draft: ThresholdDraft): ThresholdStop[] {
    return draft.stops
        .map(stop => ({ value: Number.parseFloat(stop.value), color: stop.color }))
        .filter(stop => Number.isFinite(stop.value))
        .sort((a, b) => a.value - b.value);
}

/** The draft with a stop after the given one: 10 past it, or halfway to the next. */
export function addDraftStop(draft: ThresholdDraft, afterIndex: number): ThresholdDraft {
    const colors = getNamedColorNames();
    const current = draft.stops[afterIndex];
    const currentValue = current ? Number.parseFloat(current.value) : Number.NaN;
    const nextValue = Number.parseFloat(draft.stops[afterIndex + 1]?.value ?? '');
    let value = 0;
    if (Number.isFinite(currentValue)) {
        value = Number.isFinite(nextValue) && nextValue > currentValue
            ? (currentValue + nextValue) / 2
            : currentValue + 10;
    }
    const colorIndex = current ? (colors.indexOf(current.color) + 1) % colors.length : colors.indexOf('green');
    const stop = { value: String(value), color: colors[colorIndex] ?? 'green' };
    const stops = [...draft.stops];
    stops.splice(afterIndex + 1, 0, stop);
    return { ...draft, stops };
}

function cycleColor(color: string, step: number): string {
    const colors = getNamedColorNames();
    const index = colors.indexOf(color);
    const next = ((index < 0 ? 0 : index) + step + colors.length) % colors.length;
    return colors[next] ?? color;
}

// A strip of cells across the stops' range, each in the color its value gets
export function renderThresholdScale(stops: ThresholdStop[], blend: boolean, colorLevel: ColorLevelString, width = 30): string {
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (!first || !last) {
        return '';
    }
    const span = last.value - first.value;
    // Past the last stop as far as the stops' average gap, so its color shows
    const margin = stops.length > 1 ? span / (stops.length - 1) : 10;
    const low = first.value;
    const high = last.value + margin;
    let strip = '';
    for (let cell = 0; cell < width; cell++) {
        const value = low + ((high - low) * cell) / (width - 1);
        const color = resolveThresholdColor(stops, value, blend && colorLevel !== 'ansi16');
        strip += `${getColorAnsiCode(color, colorLevel)}█`;
    }
    return `${strip}\x1b[39m`;
}

export interface ThresholdEditorProps {
    widget: WidgetItem;
    // The stops a widget starts from when the item has none, and what p restores
    preset: ThresholdStop[];
    colorLevel: ColorLevelString;
    onComplete: (updatedWidget: WidgetItem) => void;
    onCancel: () => void;
}

export const ThresholdEditor: React.FC<ThresholdEditorProps> = ({ widget, preset, colorLevel, onComplete, onCancel }) => {
    const [draft, setDraft] = useState<ThresholdDraft>(() => {
        const stops = getItemThresholds(widget);
        return toThresholdDraft(stops.length > 0 ? stops : preset, isThresholdBlend(widget));
    });
    const [rowIndex, setRowIndex] = useState(0);
    // The value shown is replaced by the first key typed on a row, as a
    // selected field would be; Backspace edits it instead
    const [fresh, setFresh] = useState(true);

    // The stops, then the blend row
    const rowCount = draft.stops.length + 1;
    const row = Math.min(rowIndex, rowCount - 1);
    const onBlendRow = row === draft.stops.length;
    const selectedStop = onBlendRow ? undefined : draft.stops[row];

    const selectRow = (index: number) => {
        setRowIndex(index);
        setFresh(true);
    };

    const updateStop = (index: number, change: Partial<StopDraft>) => {
        setDraft({
            ...draft,
            stops: draft.stops.map((stop, i) => (i === index ? { ...stop, ...change } : stop))
        });
    };

    useInput((input, rawKey) => {
        const key = withVimArrows(input, rawKey);
        if (key.return) {
            onComplete(setItemThresholds(widget, readDraftStops(draft), draft.blend));
            return;
        }
        if (key.escape) {
            onCancel();
            return;
        }
        if (key.upArrow || key.downArrow) {
            selectRow((row + (key.downArrow ? 1 : rowCount - 1)) % rowCount);
            return;
        }
        if (input === 'a') {
            const afterIndex = onBlendRow ? draft.stops.length - 1 : row;
            setDraft(addDraftStop(draft, afterIndex));
            selectRow(afterIndex + 1);
            return;
        }
        if (input === 'b') {
            setDraft({ ...draft, blend: !draft.blend });
            return;
        }
        if (input === 'p') {
            setDraft(toThresholdDraft(preset, draft.blend));
            selectRow(0);
            return;
        }
        if (input === 'x') {
            setDraft({ ...draft, stops: [] });
            selectRow(0);
            return;
        }

        if (onBlendRow) {
            if (key.leftArrow || key.rightArrow || input === ' ') {
                setDraft({ ...draft, blend: !draft.blend });
            }
            return;
        }
        if (!selectedStop) {
            return;
        }
        if (input === 'd') {
            setDraft({ ...draft, stops: draft.stops.filter((_stop, i) => i !== row) });
            selectRow(Math.max(0, row - 1));
            return;
        }
        if (key.leftArrow || key.rightArrow) {
            updateStop(row, { color: cycleColor(selectedStop.color, key.leftArrow ? -1 : 1) });
            return;
        }
        if (key.backspace || key.delete) {
            updateStop(row, { value: selectedStop.value.slice(0, -1) });
            setFresh(false);
            return;
        }
        if (shouldInsertInput(input, key) && /^[\d.-]$/.test(input)) {
            const base = fresh ? '' : selectedStop.value;
            const next = base + input;
            // A sign only leads, and one decimal point
            if (/^-?\d*\.?\d*$/.test(next)) {
                updateStop(row, { value: next });
                setFresh(false);
            }
        }
    });

    const stops = readDraftStops(draft);
    const scale = renderThresholdScale(stops, draft.blend, colorLevel);
    const blendNote = colorLevel === 'ansi16' ? ' (steps at 16 colors)' : '';

    return (
        <Box flexDirection='column'>
            <Text bold>Threshold colors</Text>
            <Text dimColor>The item takes a stop's color from its value up to the next stop's; below the first, the first's.</Text>
            <Text dimColor>↑↓ select, ←→ color, digits value, a add, d delete, b blend, p preset, x clear, Enter save, ESC cancel</Text>
            <Box marginTop={1} flexDirection='column'>
                {draft.stops.length === 0
                    ? <Text dimColor>  No stops: the item keeps its own color. a adds one, p loads the preset.</Text>
                    : draft.stops.map((stop, index) => (
                        <Text key={index}>
                            {index === row ? '▶ ' : '  '}
                            {'from '}
                            <Text bold={index === row} inverse={index === row && fresh && stop.value.length > 0}>{stop.value || ' '}</Text>
                            {'  '}
                            <Text>{`${getColorAnsiCode(stop.color, colorLevel)}${stop.color}\x1b[39m`}</Text>
                        </Text>
                    ))}
                <Text>
                    {onBlendRow ? '▶ ' : '  '}
                    {'Between stops: '}
                    <Text bold={onBlendRow}>{draft.blend ? `blend${blendNote}` : 'steps'}</Text>
                </Text>
            </Box>
            {scale ? <Box marginTop={1}><Text>{`  ${scale}`}</Text></Box> : null}
        </Box>
    );
};
