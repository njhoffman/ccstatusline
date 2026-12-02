import type { NumberFormat } from '../../types/NumberFormat';
import type {
    CustomKeybind,
    WidgetItem
} from '../../types/Widget';
import { formatPercent } from '../../utils/number-format';

import {
    renderStyledBar,
    type BarEnvironment
} from './styled-bar';

export type ContextSliderMode = 'none' | 'slider' | 'slider-only' | 'line';

const SLIDER_TOGGLE_KEYBIND: CustomKeybind = { key: 'p', label: '(p)rogress toggle', action: 'toggle-slider' };

export function getContextSliderMode(item: WidgetItem): ContextSliderMode {
    const mode = item.metadata?.display;
    if (mode === 'slider' || mode === 'slider-only' || mode === 'line') {
        return mode;
    }
    return 'none';
}

export function cycleContextSliderMode(item: WidgetItem): WidgetItem {
    const currentMode = getContextSliderMode(item);
    const nextMode: ContextSliderMode = currentMode === 'none'
        ? 'slider'
        : currentMode === 'slider'
            ? 'slider-only'
            : currentMode === 'slider-only'
                ? 'line'
                : 'none';

    if (nextMode === 'none') {
        const nextMetadata = { ...(item.metadata ?? {}) };
        delete nextMetadata.display;
        return {
            ...item,
            metadata: Object.keys(nextMetadata).length > 0 ? nextMetadata : undefined
        };
    }

    return {
        ...item,
        metadata: {
            ...(item.metadata ?? {}),
            display: nextMode
        }
    };
}

export function renderContextSlider(mode: ContextSliderMode, percent: number, env: BarEnvironment, format: NumberFormat = {}): string | null {
    if (mode === 'none') {
        return null;
    }
    if (mode === 'line') {
        return `${renderStyledBar(percent, env, { width: 16, modeStyle: 'line' })} ${formatPercent(percent, format)}`;
    }
    const slider = renderStyledBar(percent, env, { width: 10, modeStyle: 'shaded' });
    if (mode === 'slider') {
        return `${slider} ${formatPercent(percent, format)}`;
    }
    return slider;
}

export function getContextSliderModifierText(item: WidgetItem): string | undefined {
    const mode = getContextSliderMode(item);
    if (mode === 'slider') {
        return '(short bar)';
    }
    if (mode === 'slider-only') {
        return '(short bar only)';
    }
    if (mode === 'line') {
        return '(line bar)';
    }
    return undefined;
}

export function getContextSliderKeybinds(): CustomKeybind[] {
    return [SLIDER_TOGGLE_KEYBIND];
}
