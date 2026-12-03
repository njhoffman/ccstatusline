import { getColorLevelString } from '../../types/ColorLevel';
import type { RenderContext } from '../../types/RenderContext';
import type { Settings } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import { isBarActive } from '../../utils/bar-activity';
import {
    drawBar,
    getShimmerStep,
    resolveBarConfig,
    type BarStyle
} from '../../utils/bar-style';

// What a widget passes along so its bar can follow the bar settings
export interface BarEnvironment {
    item: WidgetItem;
    settings: Settings;
    context: RenderContext;
}

export interface StyledBarOptions {
    width: number;
    // The look the bar's mode had before styles existed
    modeStyle: BarStyle;
    cursorPercent?: number;
    // Set when the widget knows whether its bar is moving (a test run going);
    // otherwise a change of value in the last 30 seconds counts
    active?: boolean;
    // Colors for the filled and empty cells where no gradient is set
    filledCode?: string;
    emptyCode?: string;
}

function isActive(percent: number, env: BarEnvironment, explicit: boolean | undefined, now: number): boolean {
    if (explicit !== undefined) {
        return explicit;
    }
    const sessionId = env.context.data?.session_id;
    if (!sessionId) {
        return false;
    }
    return isBarActive({ sessionId, barId: env.item.id, value: percent, now });
}

/** A widget's bar in its configured style, gradient and animation. */
export function renderStyledBar(percent: number, env: BarEnvironment, options: StyledBarOptions): string {
    const config = resolveBarConfig(env.item, env.settings, options.modeStyle);
    // The editor's preview animates only on the clock it passes in, as if
    // the bar were moving; otherwise it stays still
    const previewNow = env.context.isPreview ? env.context.previewNow : undefined;
    const now = previewNow ?? Date.now();
    const animate = config.animation !== null && (env.context.isPreview
        ? previewNow !== undefined
        : isActive(percent, env, options.active, now));

    return drawBar(percent, {
        width: options.width,
        style: config.style,
        cursorPercent: options.cursorPercent,
        gradient: config.gradient,
        colorLevel: getColorLevelString(env.settings.colorLevel),
        shimmerStep: animate ? getShimmerStep(now) : null,
        animation: config.animation ?? undefined,
        highlight: config.highlight,
        filledCode: options.filledCode,
        emptyCode: options.emptyCode
    });
}
