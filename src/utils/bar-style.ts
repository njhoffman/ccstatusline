import {
    BAR_ANIMATIONS,
    BAR_SPEEDS,
    BAR_STYLES,
    type BarAnimation,
    type BarSpeed,
    type BarStyle
} from '../types/BarStyle';
import type { Settings } from '../types/Settings';
import type { WidgetItem } from '../types/Widget';

import {
    parseGradientSpec,
    rgbToAnsi256,
    sampleGradient,
    type Rgb
} from './gradient';

// Every progress bar is drawn here. A bar's mode (the widget's `p` key) picks
// its length, brackets and the text beside it; its style picks the glyphs.
// The style, gradient and animation come from the widget, else the global
// settings, else the look the mode always had.

export { BAR_ANIMATIONS, BAR_SPEEDS, BAR_STYLES, type BarAnimation, type BarSpeed, type BarStyle };

type ColorLevelName = 'ansi16' | 'ansi256' | 'truecolor';

const GLYPHS: Record<BarStyle, { filled: string; empty: string }> = {
    block: { filled: '█', empty: '░' },
    half: { filled: '▄', empty: '▁' },
    thin: { filled: '▂', empty: '▁' },
    line: { filled: '━', empty: '─' },
    shaded: { filled: '▓', empty: '░' },
    smooth: { filled: '█', empty: '░' },
    dots: { filled: '●', empty: '○' },
    squares: { filled: '■', empty: '□' },
    braille: { filled: '⣿', empty: '⣀' },
    ascii: { filled: '#', empty: '-' }
};

// Left-aligned eighths of a cell, for the smooth style's last filled cell
const EIGHTHS = ['', '▏', '▎', '▍', '▌', '▋', '▊', '▉'];

const CURSOR = '│';

// The default gradient: green at the start of the bar, red at its end
export const TRAFFIC_GRADIENT = 'traffic';
const TRAFFIC_STOPS: Rgb[] = [
    { r: 0x22, g: 0xc5, b: 0x5e },
    { r: 0xea, g: 0xb3, b: 0x08 },
    { r: 0xef, g: 0x44, b: 0x44 }
];

// Metadata and settings values
export const BAR_STYLE_KEY = 'barStyle';
export const BAR_GRADIENT_KEY = 'barGradient';
export const BAR_ANIMATE_KEY = 'barAnimate';
export const BAR_REVERSE_KEY = 'barReverse';
export const BAR_HIGHLIGHT_KEY = 'barHighlight';
export const BAR_SPEED_KEY = 'barSpeed';
export const BAR_GRADIENT_OFF = 'off';

// How a moving bar animates. shimmer: a bright cell sweeps the filled part and
// wraps; bounce: it sweeps back and forth; pulse: the whole filled part
// brightens and dims; flow: the gradient's colors scroll along it (shimmer
// without a gradient); edge: the leading filled cell flashes. An animate value
// of true is shimmer, the only animation before 2.26.

// The highlight the animations brighten toward, unless one is chosen
const WHITE: Rgb = { r: 255, g: 255, b: 255 };

// An animated bar moves only when Claude Code draws the status line again, so
// it counts those draws (ticks) and moves a frame or more on each: the refresh
// interval sets how often it moves, the speed how far. Frames per draw:
export const BAR_SPEED_FRAMES: Record<BarSpeed, number> = {
    slow: 0.5,
    normal: 1,
    fast: 2
};
export const DEFAULT_BAR_SPEED: BarSpeed = 'normal';
// Cells of rest between sweeps
const SHIMMER_GAP = 3;

export function isBarStyle(value: unknown): value is BarStyle {
    return typeof value === 'string' && (BAR_STYLES as readonly string[]).includes(value);
}

export function isBarSpeed(value: unknown): value is BarSpeed {
    return typeof value === 'string' && (BAR_SPEEDS as readonly string[]).includes(value);
}

/** The animation frame a bar shows after this many draws at this speed. */
export function getBarFrame(ticks: number, speed: BarSpeed): number {
    return Math.floor(ticks * BAR_SPEED_FRAMES[speed]);
}

export function isBarAnimation(value: unknown): value is BarAnimation {
    return typeof value === 'string' && (BAR_ANIMATIONS as readonly string[]).includes(value);
}

/**
 * An animate value as stored: true or 'true' is shimmer, an animation name is
 * itself, false or 'false' is none; anything else is unset (undefined).
 */
export function parseBarAnimation(value: unknown): BarAnimation | false | undefined {
    if (value === true || value === 'true') {
        return 'shimmer';
    }
    if (value === false || value === 'false') {
        return false;
    }
    return isBarAnimation(value) ? value : undefined;
}

/** Stops for a gradient value: traffic, a preset name or a gradient spec. */
export function parseBarGradient(value: string | undefined): Rgb[] | null {
    if (!value || value === BAR_GRADIENT_OFF) {
        return null;
    }
    if (value === TRAFFIC_GRADIENT) {
        return TRAFFIC_STOPS;
    }
    return parseGradientSpec(value.startsWith('gradient:') ? value : `gradient:${value}`);
}

/** A highlight color: RRGGBB, #RRGGBB or hex:RRGGBB; null for anything else. */
export function parseBarHighlight(value: string | undefined): Rgb | null {
    const hex = value?.trim().replace(/^(hex:|#)/i, '') ?? '';
    if (!/^[0-9a-f]{6}$/i.test(hex)) {
        return null;
    }
    return {
        r: Number.parseInt(hex.slice(0, 2), 16),
        g: Number.parseInt(hex.slice(2, 4), 16),
        b: Number.parseInt(hex.slice(4, 6), 16)
    };
}

export interface BarConfig {
    style: BarStyle;
    gradient: Rgb[] | null;
    animation: BarAnimation | null;
    highlight: Rgb | null;
    speed: BarSpeed;
}

type BarSettings = Pick<Settings, 'barStyle' | 'barGradient' | 'barAnimate' | 'barReverse' | 'barHighlight' | 'barSpeed'>;

/** The bar's look: the widget's own choices, then the global ones, then the mode's. */
export function resolveBarConfig(item: WidgetItem, settings: BarSettings, modeStyle: BarStyle): BarConfig {
    const metadata = item.metadata ?? {};
    const itemStyle = metadata[BAR_STYLE_KEY];
    const style = isBarStyle(itemStyle) ? itemStyle : (settings.barStyle ?? modeStyle);
    const gradientValue = metadata[BAR_GRADIENT_KEY] ?? settings.barGradient;
    const itemAnimation = parseBarAnimation(metadata[BAR_ANIMATE_KEY]);
    const animation = itemAnimation ?? parseBarAnimation(settings.barAnimate) ?? false;
    const itemReverse = metadata[BAR_REVERSE_KEY];
    const reverse = itemReverse === 'true' || (itemReverse !== 'false' && settings.barReverse === true);
    const stops = parseBarGradient(gradientValue);
    const highlight = parseBarHighlight(metadata[BAR_HIGHLIGHT_KEY]) ?? parseBarHighlight(settings.barHighlight);
    const itemSpeed = metadata[BAR_SPEED_KEY];
    const speed = isBarSpeed(itemSpeed) ? itemSpeed : (settings.barSpeed ?? DEFAULT_BAR_SPEED);

    return {
        style,
        gradient: stops && reverse ? [...stops].reverse() : stops,
        animation: animation === false ? null : animation,
        highlight,
        speed
    };
}

/** Whether any bar on these lines animates: the editor's preview then keeps time for it. */
export function hasAnimatedBars(lines: WidgetItem[][], settings: Pick<Settings, 'barAnimate'>): boolean {
    const globalAnimation = parseBarAnimation(settings.barAnimate);
    return lines.some(line => line.some((item) => {
        const own = parseBarAnimation(item.metadata?.[BAR_ANIMATE_KEY]);
        return own === undefined ? Boolean(globalAnimation) : Boolean(own);
    }));
}

export interface BarDrawOptions {
    width: number;
    style: BarStyle;
    cursorPercent?: number;
    gradient?: Rgb[] | null;
    colorLevel?: ColorLevelName;
    // The animation's step, or null for a still bar
    shimmerStep?: number | null;
    // Which animation the step drives (default shimmer), and the color it
    // brightens toward (default white)
    animation?: BarAnimation;
    highlight?: Rgb | null;
    // Foreground codes for the filled and the empty cells, used where no
    // gradient colors them: a finished test run's passed and failed share
    filledCode?: string;
    emptyCode?: string;
}

function rgbCode(rgb: Rgb, colorLevel: ColorLevelName): string {
    return colorLevel === 'truecolor'
        ? `\x1b[38;2;${rgb.r};${rgb.g};${rgb.b}m`
        : `\x1b[38;5;${rgbToAnsi256(rgb)}m`;
}

function toward(rgb: Rgb, target: Rgb, amount: number): Rgb {
    const mix = (value: number, to: number) => Math.round(value + (to - value) * amount);
    return { r: mix(rgb.r, target.r), g: mix(rgb.g, target.g), b: mix(rgb.b, target.b) };
}

// Pulse brightness per step: up and back down over six steps
const PULSE_AMOUNTS = [0, 0.2, 0.4, 0.6, 0.4, 0.2];
// How far flow moves the gradient each step, as a share of the bar
const FLOW_SHIFT = 0.08;

// How much each filled cell (by its index among the filled cells) moves toward
// the highlight at this step: 0 leaves it as it is
function makeHighlightAmount(animation: BarAnimation, step: number, filledCount: number, hasGradient: boolean): (filledIndex: number) => number {
    switch (animation) {
        case 'pulse': {
            const amount = PULSE_AMOUNTS[step % PULSE_AMOUNTS.length] ?? 0;
            return () => amount;
        }
        case 'edge': {
            const lit = step % 2 === 1;
            return index => (lit && index === filledCount - 1 ? 0.7 : 0);
        }
        case 'bounce': {
            const period = Math.max(1, 2 * (filledCount - 1));
            const phase = step % period;
            const position = phase < filledCount ? phase : period - phase;
            return index => (index === position ? 0.6 : 0);
        }
        case 'flow':
            // The gradient itself moves; without one, flow is a shimmer
            if (hasGradient) {
                return () => 0;
            }
            break;
        case 'shimmer':
            break;
    }
    const position = step % (filledCount + SHIMMER_GAP);
    return index => (index === position ? 0.6 : 0);
}

// Where along a gradient a cell samples it: its place in the bar, or with flow
// that place moved on by the step, there and back so the colors don't jump
function gradientPosition(index: number, width: number, flowStep: number | null): number {
    const place = width > 1 ? index / (width - 1) : 0;
    if (flowStep === null) {
        return place;
    }
    const moved = (place + flowStep * FLOW_SHIFT) % 2;
    return moved <= 1 ? moved : 2 - moved;
}

interface Cell {
    glyph: string;
    filled: boolean;
}

function layOutCells(percent: number, width: number, style: BarStyle): Cell[] {
    const glyphs = GLYPHS[style];
    const exact = (Math.max(0, Math.min(100, percent)) / 100) * width;
    let full = Math.round(exact);
    let partial = '';
    if (style === 'smooth') {
        full = Math.floor(exact);
        const eighths = Math.round((exact - full) * 8);
        if (eighths === 8) {
            full += 1;
        } else {
            partial = EIGHTHS[eighths] ?? '';
        }
    }
    // Rounding up fills the last cell a little early: a full bar means 100%
    if (percent < 100 && full >= width && width > 0) {
        full = width - 1;
        partial = style === 'smooth' ? EIGHTHS[7] ?? '' : '';
    }

    const cells: Cell[] = [];
    for (let i = 0; i < width; i++) {
        if (i < full) {
            cells.push({ glyph: glyphs.filled, filled: true });
        } else if (i === full && partial) {
            cells.push({ glyph: partial, filled: true });
        } else {
            cells.push({ glyph: glyphs.empty, filled: false });
        }
    }
    return cells;
}

/**
 * Draws a bar of `width` cells. Gradient and shimmer cells are colored runs,
 * each ending with `\x1b[39m`, so the widget's own color resumes after them
 * (Widget.colorsOnlyItsRuns); without either the bar is plain text.
 */
export function drawBar(percent: number, options: BarDrawOptions): string {
    const width = Math.max(0, Math.floor(options.width));
    if (width === 0) {
        return '';
    }

    const cells = layOutCells(percent, width, options.style);
    const cursorPos = options.cursorPercent !== undefined
        ? Math.min(Math.floor((Math.max(0, Math.min(100, options.cursorPercent)) / 100) * width), width - 1)
        : -1;
    if (cursorPos >= 0) {
        cells[cursorPos] = { glyph: CURSOR, filled: false };
    }

    const colorLevel = options.colorLevel ?? 'ansi16';
    const gradient = colorLevel !== 'ansi16' ? options.gradient ?? null : null;
    const filledCount = cells.filter(cell => cell.filled).length;
    const step = options.shimmerStep;
    const animating = step !== undefined && step !== null && filledCount > 0;
    const animation = options.animation ?? 'shimmer';
    const highlightAmount = animating ? makeHighlightAmount(animation, step, filledCount, gradient !== null) : () => 0;
    const flowStep = animating && animation === 'flow' && gradient ? step : null;
    // A chosen highlight needs 256 colors or more; at 16 it is bright white
    const highlight = options.highlight ?? WHITE;
    const plainHighlightCode = colorLevel === 'ansi16' || !options.highlight ? '\x1b[97m' : rgbCode(options.highlight, colorLevel);

    let output = '';
    let inRun = false;
    // The code in force, so a run of cells in one color carries it once
    let lastCode = '';
    let filledIndex = 0;
    for (const [index, cell] of cells.entries()) {
        let code = '';
        if (cell.filled) {
            const amount = highlightAmount(filledIndex);
            filledIndex++;
            if (gradient) {
                const color = sampleGradient(gradient, gradientPosition(index, width, flowStep));
                code = rgbCode(amount > 0 ? toward(color, highlight, amount) : color, colorLevel);
            } else if (amount >= 0.4) {
                code = plainHighlightCode;
            } else {
                code = options.filledCode ?? '';
            }
        } else if (!gradient) {
            code = options.emptyCode ?? '';
        }

        if (code) {
            if (code !== lastCode) {
                output += code;
            }
            inRun = true;
        } else if (inRun) {
            output += '\x1b[39m';
            inRun = false;
        }
        lastCode = code;
        output += cell.glyph;
    }

    return inRun ? `${output}\x1b[39m` : output;
}
