import type { Settings } from '../types/Settings';
import {
    getDrawIntervalSeconds,
    getWidgetRefreshOverrides
} from '../utils/widget-refresh';

// Keeps Claude Code's refreshInterval in step with ccstatusline's refresh
// intervals (utils/widget-refresh.ts): Claude Code draws as often as the
// shortest one asks, and the other widgets wait for their own.

export const DEFAULT_REFRESH_SECONDS = 10;

/**
 * The settings to save: once a widget has an interval of its own, the others
 * need the global one to follow, and it starts from how often Claude Code
 * draws now (10 seconds when it doesn't refresh on its own).
 */
export function withRefreshBase(settings: Settings, claudeInterval: number | null): Settings {
    if (settings.refreshSeconds !== undefined || getWidgetRefreshOverrides(settings).length === 0) {
        return settings;
    }
    return { ...settings, refreshSeconds: claudeInterval ?? DEFAULT_REFRESH_SECONDS };
}

/**
 * The refreshInterval Claude Code needs for these settings, or undefined when
 * it should stay as it is (no intervals set, or already right).
 */
export function getClaudeRefreshUpdate(settings: Pick<Settings, 'lines' | 'refreshSeconds'>, claudeInterval: number | null): number | undefined {
    const needed = getDrawIntervalSeconds(settings);
    return needed === null || needed === claudeInterval ? undefined : needed;
}

/**
 * The global interval set in Configure Status Line takes effect at once, like
 * Claude Code's refreshInterval it sets: the edited settings get it, and so do
 * the saved ones (null when they can't be written now), leaving other unsaved
 * edits unsaved. Claude Code's interval follows the saved widgets, so the two
 * files agree; a save with new widget intervals updates it again.
 */
export function planGlobalRefresh(edited: Settings, saved: Settings | null, seconds: number | null): { edited: Settings; saved: Settings | null; claudeInterval: number | null } {
    const persisted = saved ? applyGlobalRefresh(saved, seconds) : null;
    const next = applyGlobalRefresh(edited, seconds);
    return {
        edited: next.settings,
        saved: persisted?.settings ?? null,
        claudeInterval: (persisted ?? next).claudeInterval ?? seconds
    };
}

/** The global interval set in Configure Status Line, and what Claude Code then needs. */
export function applyGlobalRefresh<T extends Pick<Settings, 'lines' | 'refreshSeconds'>>(settings: T, seconds: number | null): { settings: T; claudeInterval: number | null } {
    const { refreshSeconds: _previous, ...rest } = settings;
    const next = (seconds === null ? rest : { ...rest, refreshSeconds: seconds }) as T;
    return { settings: next, claudeInterval: getDrawIntervalSeconds(next) };
}
