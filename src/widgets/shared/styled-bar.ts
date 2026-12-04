import { getColorLevelString } from '../../types/ColorLevel';
import type { RenderContext } from '../../types/RenderContext';
import type { Settings } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import {
    advanceBarTicks,
    isBarActive
} from '../../utils/bar-activity';
import {
    drawBar,
    getBarFrame,
    resolveBarConfig,
    type BarStyle
} from '../../utils/bar-style';
import { getPreviewWidgetTicks } from '../../utils/widget-refresh';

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

// Each run of ccstatusline is one status line draw: a bar drawn more than once
// in it (lines are laid out in passes) counts the draw once
const ticksThisRun = new Map<string, number>();

/** Forgets this run's draw counts, as a new run would: for tests. */
export function resetBarTicksThisRun(): void {
    ticksThisRun.clear();
}

// How many times the status line has drawn this animated bar
function getTicks(env: BarEnvironment, now: number): number {
    const sessionId = env.context.data?.session_id;
    if (!sessionId) {
        // No session to count in: a draw a second
        return Math.floor(now / 1000);
    }
    const key = `${sessionId}\0${env.item.id}`;
    let ticks = ticksThisRun.get(key);
    if (ticks === undefined) {
        ticks = advanceBarTicks({ sessionId, barId: env.item.id, now });
        ticksThisRun.set(key, ticks);
    }
    return ticks;
}

/** A widget's bar in its configured style, gradient and animation. */
export function renderStyledBar(percent: number, env: BarEnvironment, options: StyledBarOptions): string {
    const config = resolveBarConfig(env.item, env.settings, options.modeStyle);
    // The editor's preview animates only on the draws it counts and passes
    // in, as if the bar were moving; otherwise it stays still
    const draws = env.context.isPreview ? env.context.previewTicks : undefined;
    // A widget renders, and its bar moves, only as often as its refresh interval
    const previewTicks = draws === undefined ? undefined : getPreviewWidgetTicks(draws, env.context.previewDrawSeconds, env.item, env.settings);
    const now = Date.now();
    const animate = config.animation !== null && (env.context.isPreview
        ? previewTicks !== undefined
        : isActive(percent, env, options.active, now));
    const ticks = animate ? previewTicks ?? getTicks(env, now) : null;
    // The preview can draw the bar at another width, to try one
    const previewWidth = env.context.isPreview ? env.context.previewBarWidth : undefined;

    return drawBar(percent, {
        width: previewWidth ?? options.width,
        style: config.style,
        cursorPercent: options.cursorPercent,
        gradient: config.gradient,
        colorLevel: getColorLevelString(env.settings.colorLevel),
        shimmerStep: ticks === null ? null : getBarFrame(ticks, config.speed),
        animation: config.animation ?? undefined,
        highlight: config.highlight,
        filledCode: options.filledCode,
        emptyCode: options.emptyCode
    });
}
