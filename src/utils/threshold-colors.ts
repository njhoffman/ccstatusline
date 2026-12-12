import { getColorLevelString } from '../types/ColorLevel';
import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    ThresholdStop,
    Widget,
    WidgetItem
} from '../types/Widget';

import { getColorRgb } from './colors';
import { blendOklch } from './gradient';
import { getWidget } from './widgets';

// Threshold colors: an item's color follows the number its widget shows. The
// stops live in metadata.thresholds as "value:color" pairs, e.g.
// "0:green,50:yellow,80:red"; from each stop's value up to the next stop the
// item takes that stop's color, and below the first stop the first stop's.
// metadata.thresholdBlend 'true' blends between neighboring stops instead, at
// ansi256 and truecolor; ansi16 keeps the hard steps.

export const THRESHOLDS_KEY = 'thresholds';
export const THRESHOLD_BLEND_KEY = 'thresholdBlend';

// Presets for widgets whose number has an obvious good and bad end
export const USED_PERCENT_PRESET: ThresholdStop[] = [
    { value: 0, color: 'green' },
    { value: 50, color: 'yellow' },
    { value: 80, color: 'red' }
];
export const REMAINING_PERCENT_PRESET: ThresholdStop[] = [
    { value: 0, color: 'red' },
    { value: 20, color: 'yellow' },
    { value: 50, color: 'green' }
];
export const HIT_RATE_PRESET: ThresholdStop[] = [
    { value: 0, color: 'red' },
    { value: 20, color: 'yellow' },
    { value: 80, color: 'green' }
];

/** The preset for a percentage counted as used, or as left when `remaining`. */
export function getPercentPreset(remaining: boolean): ThresholdStop[] {
    return remaining ? REMAINING_PERCENT_PRESET : USED_PERCENT_PRESET;
}

// A stop is "value:color"; the color may hold colons itself (hex:, ansi256:)
const STOP_PATTERN = /^\s*(-?\d+(?:\.\d+)?)\s*:\s*(\S+)\s*$/;

/** The stops of a metadata.thresholds value, sorted by value; bad entries are skipped. */
export function parseThresholds(spec: string | undefined): ThresholdStop[] {
    if (!spec) {
        return [];
    }
    const stops: ThresholdStop[] = [];
    for (const part of spec.split(',')) {
        const match = STOP_PATTERN.exec(part);
        if (match?.[1] !== undefined && match[2] !== undefined) {
            stops.push({ value: Number(match[1]), color: match[2] });
        }
    }
    return stops.sort((a, b) => a.value - b.value);
}

export function formatThresholds(stops: ThresholdStop[]): string {
    return [...stops]
        .sort((a, b) => a.value - b.value)
        .map(stop => `${stop.value}:${stop.color}`)
        .join(',');
}

export function getItemThresholds(item: WidgetItem): ThresholdStop[] {
    return parseThresholds(item.metadata?.[THRESHOLDS_KEY]);
}

export function isThresholdBlend(item: WidgetItem): boolean {
    return item.metadata?.[THRESHOLD_BLEND_KEY] === 'true';
}

/**
 * The item with these stops and blend choice; no stops removes both keys, so
 * the item goes back to its own color.
 */
export function setItemThresholds(item: WidgetItem, stops: ThresholdStop[], blend: boolean): WidgetItem {
    const {
        [THRESHOLDS_KEY]: _stops,
        [THRESHOLD_BLEND_KEY]: _blend,
        ...rest
    } = item.metadata ?? {};
    const metadata: Record<string, string> = { ...rest };
    if (stops.length > 0) {
        metadata[THRESHOLDS_KEY] = formatThresholds(stops);
        if (blend) {
            metadata[THRESHOLD_BLEND_KEY] = 'true';
        }
    }
    const { metadata: _metadata, ...itemRest } = item;
    return Object.keys(metadata).length > 0 ? { ...itemRest, metadata } : itemRest;
}

function toHexColor(rgb: { r: number; g: number; b: number }): string {
    const hex = (value: number) => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, '0');
    return `hex:${hex(rgb.r)}${hex(rgb.g)}${hex(rgb.b)}`;
}

/**
 * The color for a value: the color of the last stop at or below it (the
 * first stop's below them all). With `blend`, a value between two stops gets
 * the color between theirs, as hex:RRGGBB, turning through the hues between
 * them (blendOklch) rather than fading through gray; it falls back to the step's color
 * when either stop's color has no RGB value.
 */
export function resolveThresholdColor(stops: ThresholdStop[], value: number, blend: boolean): string | undefined {
    const sorted = [...stops].sort((a, b) => a.value - b.value);
    const first = sorted[0];
    if (!first || !Number.isFinite(value)) {
        return undefined;
    }

    let index = 0;
    for (let i = 0; i < sorted.length; i++) {
        if ((sorted[i]?.value ?? Infinity) <= value) {
            index = i;
        }
    }
    const lower = sorted[index] ?? first;
    const upper = sorted[index + 1];
    if (!blend || !upper || value <= lower.value || upper.value === lower.value) {
        return lower.color;
    }

    const lowerRgb = getColorRgb(lower.color);
    const upperRgb = getColorRgb(upper.color);
    if (!lowerRgb || !upperRgb) {
        return lower.color;
    }
    const fraction = (value - lower.value) / (upper.value - lower.value);
    return toHexColor(blendOklch(lowerRgb, upperRgb, fraction));
}

/** The item list's note for an item with thresholds, e.g. "(thresholds: 0 50 80, blend)". */
export function getThresholdModifierText(item: WidgetItem): string | undefined {
    const stops = getItemThresholds(item);
    if (stops.length === 0) {
        return undefined;
    }
    const values = stops.map(stop => String(stop.value)).join(' ');
    return `(thresholds: ${values}${isThresholdBlend(item) ? ', blend' : ''})`;
}

/** Whether the widget offers threshold colors (the items editor's T key). */
export function supportsThresholds(widget: Widget | null | undefined): boolean {
    return widget !== null && widget !== undefined && 'getThresholdPreset' in widget && 'getNumericValue' in widget;
}

// Items whose color came from their thresholds this render: the renderer lets
// that color stand over a Powerline theme's, as the signal it is
const thresholdColoredItems = new WeakSet<WidgetItem>();

export function isThresholdColored(item: WidgetItem): boolean {
    return thresholdColoredItems.has(item);
}

/**
 * The item colored by its thresholds for this render, or the item itself when
 * it has none, its widget offers none or it has no number to compare now.
 */
export function applyItemThreshold(item: WidgetItem, settings: Settings, context: RenderContext): WidgetItem {
    const stops = getItemThresholds(item);
    if (stops.length === 0) {
        return item;
    }
    const widget = getWidget(item.type);
    if (!widget?.getNumericValue || !supportsThresholds(widget)) {
        return item;
    }
    const value = widget.getNumericValue(context, item);
    if (value === null) {
        return item;
    }
    const blend = isThresholdBlend(item) && getColorLevelString(settings.colorLevel) !== 'ansi16';
    const color = resolveThresholdColor(stops, value, blend);
    if (!color) {
        return item;
    }
    const colored = { ...item, color };
    thresholdColoredItems.add(colored);
    return colored;
}

/** Every line's items, those with thresholds colored for this render. */
export function applyThresholdColors(lines: WidgetItem[][], settings: Settings, context: RenderContext): WidgetItem[][] {
    if (!lines.some(line => line.some(item => item.metadata?.[THRESHOLDS_KEY]))) {
        return lines;
    }
    return lines.map(line => line.map(item => applyItemThreshold(item, settings, context)));
}
