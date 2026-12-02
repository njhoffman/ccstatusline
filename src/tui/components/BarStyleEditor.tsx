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
import {
    BAR_ANIMATE_KEY,
    BAR_GRADIENT_KEY,
    BAR_GRADIENT_OFF,
    BAR_STYLES,
    BAR_STYLE_KEY,
    TRAFFIC_GRADIENT,
    drawBar,
    isBarStyle,
    parseBarGradient,
    type BarStyle
} from '../../utils/bar-style';
import { GRADIENT_PRESET_NAMES } from '../../utils/gradient';
import { withVimArrows } from '../../utils/input-guards';

export const EDIT_BAR_STYLE_ACTION = 'edit-bar-style';

const BAR_STYLE_KEYBIND: CustomKeybind = { key: 'B', label: '(B)ar style…', action: EDIT_BAR_STYLE_ACTION };

export function getBarStyleKeybind(): CustomKeybind {
    return BAR_STYLE_KEYBIND;
}

// A choice left undefined falls back: a widget's to the global settings, the
// global settings' to the look each bar mode always had
export interface BarChoice {
    style?: BarStyle;
    gradient?: string;
    animate?: boolean;
}

export type BarScope = 'widget' | 'global';

type Row = 'style' | 'gradient' | 'animate';
const ROWS: Row[] = ['style', 'gradient', 'animate'];

function cycle<T>(values: T[], current: T, step: number): T {
    const index = values.indexOf(current);
    const next = ((index < 0 ? 0 : index) + step + values.length) % values.length;
    return values[next] as T;
}

export function getStyleChoices(): (BarStyle | undefined)[] {
    return [undefined, ...BAR_STYLES];
}

/** Gradient values to cycle through; a custom spec in use stays among them. */
export function getGradientChoices(scope: BarScope, current: string | undefined): (string | undefined)[] {
    const choices: (string | undefined)[] = [undefined];
    if (scope === 'widget') {
        choices.push(BAR_GRADIENT_OFF);
    }
    choices.push(TRAFFIC_GRADIENT, ...GRADIENT_PRESET_NAMES);
    if (current !== undefined && !choices.includes(current)) {
        choices.push(current);
    }
    return choices;
}

export function getAnimateChoices(scope: BarScope): (boolean | undefined)[] {
    return scope === 'widget' ? [undefined, true, false] : [undefined, true];
}

export function readWidgetBarChoice(widget: WidgetItem): BarChoice {
    const metadata = widget.metadata ?? {};
    const style = metadata[BAR_STYLE_KEY];
    const animate = metadata[BAR_ANIMATE_KEY];
    return {
        style: isBarStyle(style) ? style : undefined,
        gradient: metadata[BAR_GRADIENT_KEY],
        animate: animate === 'true' ? true : animate === 'false' ? false : undefined
    };
}

/** The widget with the choice stored in its metadata; inherited values are removed. */
export function applyWidgetBarChoice(widget: WidgetItem, choice: BarChoice): WidgetItem {
    const {
        [BAR_STYLE_KEY]: _style,
        [BAR_GRADIENT_KEY]: _gradient,
        [BAR_ANIMATE_KEY]: _animate,
        ...rest
    } = widget.metadata ?? {};
    const metadata: Record<string, string> = { ...rest };
    if (choice.style) {
        metadata[BAR_STYLE_KEY] = choice.style;
    }
    if (choice.gradient) {
        metadata[BAR_GRADIENT_KEY] = choice.gradient;
    }
    if (choice.animate !== undefined) {
        metadata[BAR_ANIMATE_KEY] = String(choice.animate);
    }
    return { ...widget, metadata: Object.keys(metadata).length > 0 ? metadata : undefined };
}

function describe(row: Row, choice: BarChoice, scope: BarScope): string {
    const unset = scope === 'widget' ? 'inherit' : 'mode default';
    switch (row) {
        case 'style':
            return choice.style ?? unset;
        case 'gradient':
            return choice.gradient ?? (scope === 'widget' ? 'inherit' : 'off');
        case 'animate':
            return choice.animate === undefined ? (scope === 'widget' ? 'inherit' : 'off') : (choice.animate ? 'on' : 'off');
    }
}

const HINTS: Record<Row, string> = {
    style: 'the glyphs; the (p) mode still sets the length and brackets',
    gradient: 'colors the filled cells by position (needs 256 colors)',
    animate: 'a bright cell sweeps the bar while its value is changing'
};

export interface BarStyleEditorProps {
    scope: BarScope;
    initial: BarChoice;
    onComplete: (choice: BarChoice) => void;
    onCancel: () => void;
}

export const BarStyleEditor: React.FC<BarStyleEditorProps> = ({ scope, initial, onComplete, onCancel }) => {
    const [choice, setChoice] = useState<BarChoice>(initial);
    const [rowIndex, setRowIndex] = useState(0);
    const row = ROWS[rowIndex] ?? 'style';

    useInput((input, rawKey) => {
        const key = withVimArrows(input, rawKey);
        if (key.return) {
            onComplete(choice);
            return;
        }
        if (key.escape) {
            onCancel();
            return;
        }
        if (key.upArrow || key.downArrow) {
            setRowIndex((rowIndex + (key.downArrow ? 1 : ROWS.length - 1)) % ROWS.length);
            return;
        }
        if (!key.leftArrow && !key.rightArrow && input !== ' ') {
            return;
        }

        const step = key.leftArrow ? -1 : 1;
        if (row === 'style') {
            setChoice({ ...choice, style: cycle(getStyleChoices(), choice.style, step) });
        } else if (row === 'gradient') {
            setChoice({ ...choice, gradient: cycle(getGradientChoices(scope, initial.gradient), choice.gradient, step) });
        } else {
            setChoice({ ...choice, animate: cycle(getAnimateChoices(scope), choice.animate, step) });
        }
    });

    const sample = drawBar(60, {
        width: 16,
        style: choice.style ?? 'block',
        gradient: choice.gradient === BAR_GRADIENT_OFF ? null : parseBarGradient(choice.gradient),
        colorLevel: 'truecolor'
    });

    return (
        <Box flexDirection='column'>
            <Text bold>{scope === 'widget' ? 'Bar Style' : 'Progress Bars (all widgets)'}</Text>
            <Text dimColor>↑↓ select, ←→ or Space change, Enter save, ESC cancel</Text>
            <Box marginTop={1} flexDirection='column'>
                {ROWS.map(name => (
                    <Text key={name}>
                        {name === row ? '▶ ' : '  '}
                        {`${name === 'style' ? 'Style' : name === 'gradient' ? 'Gradient' : 'Animate'}: `}
                        <Text bold={name === row}>{describe(name, choice, scope)}</Text>
                        {name === row ? <Text dimColor>{`  ${HINTS[name]}`}</Text> : null}
                    </Text>
                ))}
            </Box>
            <Box marginTop={1}>
                <Text>
                    {'Sample: '}
                    {sample}
                </Text>
            </Box>
            {scope === 'widget'
                ? <Text dimColor>Inherit uses the Progress Bars setting under Global Overrides.</Text>
                : <Text dimColor>A widget's own Bar Style (B in the line editor) wins over these.</Text>}
        </Box>
    );
};
