import {
    BAR_STYLES,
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

export { BAR_STYLES, type BarStyle };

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
export const BAR_GRADIENT_OFF = 'off';

// A shimmer step every half second; the bar moves only when the status line
// is drawn again, so the refresh interval sets how smooth it looks
const SHIMMER_STEP_MS = 500;
// Cells of rest between sweeps
const SHIMMER_GAP = 3;

export function isBarStyle(value: unknown): value is BarStyle {
    return typeof value === 'string' && (BAR_STYLES as readonly string[]).includes(value);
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

export interface BarConfig {
    style: BarStyle;
    gradient: Rgb[] | null;
    animate: boolean;
}

/** The bar's look: the widget's own choices, then the global ones, then the mode's. */
export function resolveBarConfig(item: WidgetItem, settings: Pick<Settings, 'barStyle' | 'barGradient' | 'barAnimate'>, modeStyle: BarStyle): BarConfig {
    const metadata = item.metadata ?? {};
    const itemStyle = metadata[BAR_STYLE_KEY];
    const style = isBarStyle(itemStyle) ? itemStyle : (settings.barStyle ?? modeStyle);
    const gradientValue = metadata[BAR_GRADIENT_KEY] ?? settings.barGradient;
    const itemAnimate = metadata[BAR_ANIMATE_KEY];
    const animate = itemAnimate === 'true' || (itemAnimate !== 'false' && settings.barAnimate === true);

    return { style, gradient: parseBarGradient(gradientValue), animate };
}

export interface BarDrawOptions {
    width: number;
    style: BarStyle;
    cursorPercent?: number;
    gradient?: Rgb[] | null;
    colorLevel?: ColorLevelName;
    // The shimmer's step, or null for a still bar
    shimmerStep?: number | null;
    // Foreground codes for the filled and the empty cells, used where no
    // gradient colors them: a finished test run's passed and failed share
    filledCode?: string;
    emptyCode?: string;
}

export function getShimmerStep(now: number): number {
    return Math.floor(now / SHIMMER_STEP_MS);
}

function rgbCode(rgb: Rgb, colorLevel: ColorLevelName): string {
    return colorLevel === 'truecolor'
        ? `\x1b[38;2;${rgb.r};${rgb.g};${rgb.b}m`
        : `\x1b[38;5;${rgbToAnsi256(rgb)}m`;
}

function towardWhite(rgb: Rgb, amount: number): Rgb {
    const mix = (value: number) => Math.round(value + (255 - value) * amount);
    return { r: mix(rgb.r), g: mix(rgb.g), b: mix(rgb.b) };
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
    const shimmerStep = options.shimmerStep;
    const shimmerPos = shimmerStep !== undefined && shimmerStep !== null && filledCount > 0
        ? shimmerStep % (filledCount + SHIMMER_GAP)
        : -1;

    let output = '';
    let inRun = false;
    // The code in force, so a run of cells in one color carries it once
    let lastCode = '';
    let filledIndex = 0;
    for (const [index, cell] of cells.entries()) {
        let code = '';
        if (cell.filled) {
            const shimmering = filledIndex === shimmerPos;
            filledIndex++;
            if (gradient) {
                const color = sampleGradient(gradient, width > 1 ? index / (width - 1) : 0);
                code = rgbCode(shimmering ? towardWhite(color, 0.6) : color, colorLevel);
            } else if (shimmering) {
                code = '\x1b[97m';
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
