import type { ColorLevelString } from '../../types/ColorLevel';
import type { WidgetItem } from '../../types/Widget';
import { getColorAnsiCode } from '../../utils/colors';

import { removeMetadataKeys } from './metadata';

// One part of a widget's text that can carry its own color. A null default
// leaves the part in the widget's color until one is chosen.
export interface ColorPart {
    key: string;
    label: string;
    defaultColor: string | null;
}

const PART_COLORS_KEY = 'partColors';
const PART_COLOR_KEY_PREFIX = 'color.';
// Stored for a part set back to the widget's color when its default is a color
export const WIDGET_COLOR = 'widget';

function setMetadataValue(item: WidgetItem, key: string, value: string | null): WidgetItem {
    const cleaned = removeMetadataKeys(item, [key]);
    return value === null ? cleaned : { ...cleaned, metadata: { ...cleaned.metadata, [key]: value } };
}

/** Part colors are on unless turned off. */
export function isPartColorsEnabled(item: WidgetItem): boolean {
    return item.metadata?.[PART_COLORS_KEY] !== 'off';
}

export function setPartColorsEnabled(item: WidgetItem, enabled: boolean): WidgetItem {
    return setMetadataValue(item, PART_COLORS_KEY, enabled ? null : 'off');
}

/** The part's color, or null when it takes the widget's. */
export function getPartColor(item: WidgetItem, part: ColorPart): string | null {
    const stored = item.metadata?.[`${PART_COLOR_KEY_PREFIX}${part.key}`];
    if (stored === undefined) {
        return part.defaultColor;
    }
    return stored === WIDGET_COLOR ? null : stored;
}

// Null means the widget's color; a value equal to the default is left unstored
export function setPartColor(item: WidgetItem, part: ColorPart, color: string | null): WidgetItem {
    const key = `${PART_COLOR_KEY_PREFIX}${part.key}`;
    if (color === part.defaultColor) {
        return setMetadataValue(item, key, null);
    }
    return setMetadataValue(item, key, color ?? WIDGET_COLOR);
}

export function resetPartColors(item: WidgetItem, parts: ColorPart[]): WidgetItem {
    return removeMetadataKeys(item, [PART_COLORS_KEY, ...parts.map(part => `${PART_COLOR_KEY_PREFIX}${part.key}`)]);
}

export interface PartPaintOptions {
    colorLevel: ColorLevelString;
    // No Color: the status line draws no colors at all
    colorsDisabled: boolean;
}

export type PartPainter = (text: string, part: ColorPart) => string;

/**
 * Wraps a part's text in its color, ending with the default-foreground code so
 * the renderer returns to the widget's color after it (Widget.colorsOnlyItsRuns).
 * Text is left plain while part colors are off, at No Color, and for parts in
 * the widget's color.
 */
export function makePartPainter(item: WidgetItem, options: PartPaintOptions): PartPainter {
    const enabled = isPartColorsEnabled(item) && !options.colorsDisabled;
    return (text, part) => {
        if (!enabled || text.length === 0) {
            return text;
        }
        const color = getPartColor(item, part);
        const code = color ? getColorAnsiCode(color, options.colorLevel) : '';
        return code ? `${code}${text}\x1b[39m` : text;
    };
}

/** The foreground code a part draws in, or '' when it draws in the widget's color. */
export function getPartColorCode(item: WidgetItem, part: ColorPart, options: PartPaintOptions): string {
    if (!isPartColorsEnabled(item) || options.colorsDisabled) {
        return '';
    }
    const color = getPartColor(item, part);
    return color ? getColorAnsiCode(color, options.colorLevel) : '';
}
