import React from 'react';

// The editor's previews move animated bars as the status line would: one draw
// every refresh interval Claude Code is set to (the shortest of the widgets'
// refresh intervals, once any is set), so the preview shows how often a bar
// moves and how far each time at its speed. A widget on a longer interval
// moves its bar only on the draws it renders on (utils/widget-refresh.ts).

// Claude Code without a refresh interval redraws only on events; ccstatusline
// sets 10 seconds on install, so the preview assumes that
export const DEFAULT_PREVIEW_REFRESH_SECONDS = 10;

export const PreviewRefreshContext = React.createContext<number>(DEFAULT_PREVIEW_REFRESH_SECONDS);

/** Claude Code's refresh interval in seconds as the previews use it. */
export function getPreviewRefreshSeconds(interval: number | null | undefined): number {
    return interval !== null && interval !== undefined && interval > 0 ? interval : DEFAULT_PREVIEW_REFRESH_SECONDS;
}

/**
 * Status line draws counted while active: one more every refresh interval,
 * undefined while inactive (still bars).
 */
export function usePreviewTicks(active: boolean): number | undefined {
    const refreshSeconds = React.useContext(PreviewRefreshContext);
    const [ticks, setTicks] = React.useState(0);
    React.useEffect(() => {
        if (!active) {
            return;
        }
        const timer = setInterval(() => { setTicks(value => value + 1); }, refreshSeconds * 1000);
        return () => { clearInterval(timer); };
    }, [active, refreshSeconds]);
    return active ? ticks : undefined;
}
