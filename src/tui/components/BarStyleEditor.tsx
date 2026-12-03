import {
    Box,
    Text,
    useInput
} from 'ink';
import React, {
    useEffect,
    useState
} from 'react';

import type {
    CustomKeybind,
    WidgetItem
} from '../../types/Widget';
import {
    BAR_ANIMATE_KEY,
    BAR_ANIMATIONS,
    BAR_GRADIENT_KEY,
    BAR_GRADIENT_OFF,
    BAR_HIGHLIGHT_KEY,
    BAR_REVERSE_KEY,
    BAR_STYLES,
    BAR_STYLE_KEY,
    SHIMMER_STEP_MS,
    TRAFFIC_GRADIENT,
    drawBar,
    isBarStyle,
    parseBarAnimation,
    parseBarGradient,
    parseBarHighlight,
    type BarAnimation,
    type BarStyle
} from '../../utils/bar-style';
import { GRADIENT_PRESET_NAMES } from '../../utils/gradient';
import {
    getPlainInput,
    shouldInsertInput,
    withVimArrows
} from '../../utils/input-guards';

export const EDIT_BAR_STYLE_ACTION = 'edit-bar-style';

const BAR_STYLE_KEYBIND: CustomKeybind = { key: 'B', label: '(B)ar style…', action: EDIT_BAR_STYLE_ACTION };

export function getBarStyleKeybind(): CustomKeybind {
    return BAR_STYLE_KEYBIND;
}

// A choice left undefined falls back: a widget's to the global settings, the
// global settings' to the look each bar mode always had. animate false is a
// widget's own "no animation".
export interface BarChoice {
    style?: BarStyle;
    gradient?: string;
    reverse?: boolean;
    animate?: BarAnimation | false;
    highlight?: string;
}

export type BarScope = 'widget' | 'global';

type Row = 'style' | 'gradient' | 'reverse' | 'animate' | 'highlight';
const ROWS: Row[] = ['style', 'gradient', 'reverse', 'animate', 'highlight'];
const ROW_LABELS: Record<Row, string> = {
    style: 'Style',
    gradient: 'Gradient',
    reverse: 'Reverse',
    animate: 'Animate',
    highlight: 'Highlight'
};
// The rows that take a typed value with x
const TYPED_ROWS: Row[] = ['gradient', 'highlight'];

// Highlights to cycle through; any other hex color can be typed
export const HIGHLIGHT_CHOICES: string[] = ['ffffff', 'ffd700', '00e5ff', 'ff4fd8', 'a3ff12'];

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

export function getReverseChoices(scope: BarScope): (boolean | undefined)[] {
    return scope === 'widget' ? [undefined, true, false] : [undefined, true];
}

export function getAnimateChoices(scope: BarScope): (BarAnimation | false | undefined)[] {
    return scope === 'widget' ? [undefined, false, ...BAR_ANIMATIONS] : [undefined, ...BAR_ANIMATIONS];
}

/** Highlights to cycle through; a custom one in use stays among them. */
export function getHighlightChoices(current: string | undefined): (string | undefined)[] {
    const choices: (string | undefined)[] = [undefined, ...HIGHLIGHT_CHOICES];
    if (current !== undefined && !choices.includes(current)) {
        choices.push(current);
    }
    return choices;
}

/** A typed gradient: two or more stops (#RRGGBB, RRGGBB or hex:RRGGBB) split by commas or dashes, or a preset name. */
export function parseTypedGradient(text: string): string | null {
    const value = text.trim();
    return value && parseBarGradient(value) !== null ? value : null;
}

/** A typed highlight as stored, RRGGBB in lowercase; null when it isn't a hex color. */
export function parseTypedHighlight(text: string): string | null {
    const rgb = parseBarHighlight(text);
    if (!rgb) {
        return null;
    }
    return [rgb.r, rgb.g, rgb.b].map(value => value.toString(16).padStart(2, '0')).join('');
}

export function readWidgetBarChoice(widget: WidgetItem): BarChoice {
    const metadata = widget.metadata ?? {};
    const style = metadata[BAR_STYLE_KEY];
    const reverse = metadata[BAR_REVERSE_KEY];
    const highlight = metadata[BAR_HIGHLIGHT_KEY];
    return {
        style: isBarStyle(style) ? style : undefined,
        gradient: metadata[BAR_GRADIENT_KEY],
        reverse: reverse === 'true' ? true : reverse === 'false' ? false : undefined,
        animate: parseBarAnimation(metadata[BAR_ANIMATE_KEY]),
        highlight: highlight === undefined ? undefined : parseTypedHighlight(highlight) ?? undefined
    };
}

/** The widget with the choice stored in its metadata; inherited values are removed. */
export function applyWidgetBarChoice(widget: WidgetItem, choice: BarChoice): WidgetItem {
    const {
        [BAR_STYLE_KEY]: _style,
        [BAR_GRADIENT_KEY]: _gradient,
        [BAR_REVERSE_KEY]: _reverse,
        [BAR_ANIMATE_KEY]: _animate,
        [BAR_HIGHLIGHT_KEY]: _highlight,
        ...rest
    } = widget.metadata ?? {};
    const metadata: Record<string, string> = { ...rest };
    if (choice.style) {
        metadata[BAR_STYLE_KEY] = choice.style;
    }
    if (choice.gradient) {
        metadata[BAR_GRADIENT_KEY] = choice.gradient;
    }
    if (choice.reverse !== undefined) {
        metadata[BAR_REVERSE_KEY] = String(choice.reverse);
    }
    if (choice.animate !== undefined) {
        metadata[BAR_ANIMATE_KEY] = String(choice.animate);
    }
    if (choice.highlight) {
        metadata[BAR_HIGHLIGHT_KEY] = choice.highlight;
    }
    return { ...widget, metadata: Object.keys(metadata).length > 0 ? metadata : undefined };
}

function describe(row: Row, choice: BarChoice, scope: BarScope): string {
    const inherit = scope === 'widget' ? 'inherit' : null;
    switch (row) {
        case 'style':
            return choice.style ?? inherit ?? 'mode default';
        case 'gradient':
            return choice.gradient ?? inherit ?? 'off';
        case 'reverse':
            return choice.reverse === undefined ? (inherit ?? 'off') : (choice.reverse ? 'on' : 'off');
        case 'animate':
            return choice.animate === undefined ? (inherit ?? 'off') : (choice.animate === false ? 'off' : choice.animate);
        case 'highlight':
            return choice.highlight ? `#${choice.highlight}` : (inherit ?? 'white');
    }
}

const HINTS: Record<Row, string> = {
    style: 'the glyphs; the (p) mode still sets the length and brackets',
    gradient: 'colors the filled cells by position (needs 256 colors); (x) type stops',
    reverse: 'runs the gradient from its last color to its first',
    animate: 'how the bar moves while its value is changing',
    highlight: 'the color animations brighten toward; (x) type a hex color'
};

const TYPED_PROMPTS: Partial<Record<Row, string>> = {
    gradient: 'Gradient stops, e.g. #22c55e,#eab308,#ef4444: ',
    highlight: 'Highlight color, e.g. #ffd700: '
};

export interface BarStyleEditorProps {
    scope: BarScope;
    initial: BarChoice;
    onComplete: (choice: BarChoice) => void;
    onCancel: () => void;
}

/** The editor's sample bar for a choice, at an animation step or still. */
export function drawSampleBar(choice: BarChoice, step: number | null): string {
    const stops = choice.gradient === BAR_GRADIENT_OFF ? null : parseBarGradient(choice.gradient);
    const animation = choice.animate === false ? undefined : choice.animate;
    return drawBar(60, {
        width: 16,
        style: choice.style ?? 'block',
        gradient: stops && choice.reverse ? [...stops].reverse() : stops,
        colorLevel: 'truecolor',
        shimmerStep: animation ? step : null,
        animation,
        highlight: parseBarHighlight(choice.highlight)
    });
}

export const BarStyleEditor: React.FC<BarStyleEditorProps> = ({ scope, initial, onComplete, onCancel }) => {
    const [choice, setChoice] = useState<BarChoice>(initial);
    const [rowIndex, setRowIndex] = useState(0);
    const [typed, setTyped] = useState<string | null>(null);
    const [typedError, setTypedError] = useState(false);
    const [step, setStep] = useState(0);
    const row = ROWS[rowIndex] ?? 'style';
    const animating = Boolean(choice.animate);

    // The sample moves while an animation is chosen
    useEffect(() => {
        if (!animating) {
            return;
        }
        const timer = setInterval(() => { setStep(value => value + 1); }, SHIMMER_STEP_MS);
        return () => { clearInterval(timer); };
    }, [animating]);

    const closeTyped = () => {
        setTyped(null);
        setTypedError(false);
    };

    useInput((input, rawKey) => {
        if (typed !== null) {
            if (rawKey.escape) {
                closeTyped();
            } else if (rawKey.return) {
                const value = row === 'gradient' ? parseTypedGradient(typed) : parseTypedHighlight(typed);
                if (value === null) {
                    setTypedError(true);
                    return;
                }
                setChoice(row === 'gradient' ? { ...choice, gradient: value } : { ...choice, highlight: value });
                closeTyped();
            } else if (rawKey.backspace || rawKey.delete) {
                setTyped(typed.slice(0, -1));
            } else if (shouldInsertInput(input, rawKey)) {
                setTyped(typed + input);
                setTypedError(false);
            }
            return;
        }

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
        if (getPlainInput(input, key) === 'x' && TYPED_ROWS.includes(row)) {
            setTyped('');
            setTypedError(false);
            return;
        }
        if (!key.leftArrow && !key.rightArrow && input !== ' ') {
            return;
        }

        const direction = key.leftArrow ? -1 : 1;
        switch (row) {
            case 'style':
                setChoice({ ...choice, style: cycle(getStyleChoices(), choice.style, direction) });
                break;
            case 'gradient':
                setChoice({ ...choice, gradient: cycle(getGradientChoices(scope, initial.gradient), choice.gradient, direction) });
                break;
            case 'reverse':
                setChoice({ ...choice, reverse: cycle(getReverseChoices(scope), choice.reverse, direction) });
                break;
            case 'animate':
                setChoice({ ...choice, animate: cycle(getAnimateChoices(scope), choice.animate, direction) });
                break;
            case 'highlight':
                setChoice({ ...choice, highlight: cycle(getHighlightChoices(initial.highlight), choice.highlight, direction) });
                break;
        }
    });

    return (
        <Box flexDirection='column'>
            <Text bold>{scope === 'widget' ? 'Bar Style' : 'Progress Bars (all widgets)'}</Text>
            <Text dimColor>↑↓ select, ←→ or Space change, (x) type a value, Enter save, ESC cancel</Text>
            <Box marginTop={1} flexDirection='column'>
                {ROWS.map(name => (
                    <Text key={name}>
                        {name === row ? '▶ ' : '  '}
                        {`${ROW_LABELS[name]}: `}
                        <Text bold={name === row}>{describe(name, choice, scope)}</Text>
                        {name === row ? <Text dimColor>{`  ${HINTS[name]}`}</Text> : null}
                    </Text>
                ))}
            </Box>
            {typed !== null
                ? (
                    <Box marginTop={1} flexDirection='column'>
                        <Text>
                            {TYPED_PROMPTS[row] ?? ''}
                            {typed}
                            <Text inverse> </Text>
                        </Text>
                        {typedError
                            ? <Text color='red'>{row === 'gradient' ? 'Give two or more hex colors, split by commas or dashes, or a preset name.' : 'Give a hex color: RRGGBB or #RRGGBB.'}</Text>
                            : <Text dimColor>Enter to use, ESC to cancel</Text>}
                    </Box>
                )
                : null}
            <Box marginTop={1}>
                <Text>
                    {'Sample: '}
                    {drawSampleBar(choice, animating ? step : null)}
                </Text>
            </Box>
            {scope === 'widget'
                ? <Text dimColor>Inherit uses the Progress Bars setting under Global Overrides.</Text>
                : <Text dimColor>A widget's own Bar Style (B in the line editor) wins over these.</Text>}
        </Box>
    );
};
