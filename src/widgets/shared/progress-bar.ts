import { drawBar } from '../../utils/bar-style';

export interface TimerProgressBarOptions { cursorPercent?: number }

// The plain bars, as they looked before bar styles; styled bars go through
// renderStyledBar (styled-bar.ts)
export function makeTimerProgressBar(
    percent: number,
    width: number,
    options?: TimerProgressBarOptions
): string {
    return drawBar(percent, { width, style: 'block', cursorPercent: options?.cursorPercent });
}

export function makeLineProgressBar(percent: number, width = 16, options?: TimerProgressBarOptions): string {
    return drawBar(percent, { width, style: 'line', cursorPercent: options?.cursorPercent });
}
