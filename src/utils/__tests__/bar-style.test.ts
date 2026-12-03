import {
    describe,
    expect,
    it
} from 'vitest';

import { DEFAULT_SETTINGS } from '../../types/Settings';
import {
    BAR_STYLES,
    drawBar,
    parseBarGradient,
    resolveBarConfig
} from '../bar-style';

const plain = (text: string) => text.replace(/\x1b\[[0-9;]*m/g, '');

describe('drawBar', () => {
    it('draws every style at the requested width', () => {
        const expected: Record<string, string> = {
            block: '█████░░░░░',
            half: '▄▄▄▄▄▁▁▁▁▁',
            thin: '▂▂▂▂▂▁▁▁▁▁',
            line: '━━━━━─────',
            shaded: '▓▓▓▓▓░░░░░',
            smooth: '█████░░░░░',
            dots: '●●●●●○○○○○',
            squares: '■■■■■□□□□□',
            braille: '⣿⣿⣿⣿⣿⣀⣀⣀⣀⣀',
            ascii: '#####-----'
        };
        for (const style of BAR_STYLES) {
            expect(`${style}: ${drawBar(50, { width: 10, style })}`).toBe(`${style}: ${expected[style]}`);
        }
    });

    it('colors the filled and empty cells with the given codes, unless a gradient colors them', () => {
        const options = { width: 4, style: 'ascii' as const, filledCode: '<g>', emptyCode: '<r>' };
        expect(drawBar(50, options)).toBe('<g>##<r>--\x1b[39m');
        expect(drawBar(100, options)).toBe('<g>####\x1b[39m');
        expect(drawBar(50, { width: 4, style: 'ascii' })).toBe('##--');
        const gradient = drawBar(50, { ...options, gradient: [{ r: 0, g: 0, b: 255 }, { r: 255, g: 0, b: 0 }], colorLevel: 'truecolor' });
        expect(gradient).not.toContain('<g>');
        expect(gradient).not.toContain('<r>');
    });

    it('shows eighths of a cell in the smooth style', () => {
        expect(drawBar(55, { width: 10, style: 'smooth' })).toBe('█████▌░░░░');
        expect(drawBar(12.5, { width: 4, style: 'smooth' })).toBe('▌░░░');
        // Seven and a half eighths round up to a whole cell
        expect(drawBar(99.6, { width: 4, style: 'smooth' })).toBe('████');
    });

    it('clamps the percent and draws nothing at width 0', () => {
        expect(drawBar(-5, { width: 4, style: 'block' })).toBe('░░░░');
        expect(drawBar(150, { width: 4, style: 'block' })).toBe('████');
        expect(drawBar(50, { width: 0, style: 'block' })).toBe('');
    });

    it('keeps the time cursor', () => {
        expect(drawBar(50, { width: 10, style: 'dots', cursorPercent: 90 })).toBe('●●●●●○○○○│');
    });

    it('colors filled cells by position as runs that end in the default foreground', () => {
        const stops = parseBarGradient('traffic');
        const bar = drawBar(50, { width: 4, style: 'block', gradient: stops, colorLevel: 'truecolor' });

        expect(plain(bar)).toBe('██░░');
        expect(bar.startsWith('\x1b[38;2;34;197;94m█')).toBe(true);
        expect(bar).toMatch(/^(\x1b\[38;2;[0-9;]+m█){2}\x1b\[39m░░$/);
        expect(drawBar(100, { width: 2, style: 'block', gradient: stops, colorLevel: 'ansi256' })).toMatch(/^(\x1b\[38;5;\d+m█){2}\x1b\[39m$/);
    });

    it('leaves the gradient out at 16 colors', () => {
        expect(drawBar(50, { width: 4, style: 'block', gradient: parseBarGradient('traffic'), colorLevel: 'ansi16' })).toBe('██░░');
    });

    it('moves one bright cell along the filled part, resting between sweeps', () => {
        const at = (step: number) => drawBar(60, { width: 5, style: 'block', shimmerStep: step });

        expect(at(0)).toBe('\x1b[97m█\x1b[39m██░░');
        expect(at(2)).toBe('██\x1b[97m█\x1b[39m░░');
        // Three filled cells and three of rest
        expect(at(3)).toBe('███░░');
        expect(at(6)).toBe(at(0));
        expect(drawBar(0, { width: 3, style: 'block', shimmerStep: 0 })).toBe('░░░');
    });

    it('brightens the gradient color of the shimmering cell', () => {
        const stops = parseBarGradient('traffic');
        const still = drawBar(100, { width: 3, style: 'block', gradient: stops, colorLevel: 'truecolor' });
        const shimmer = drawBar(100, { width: 3, style: 'block', gradient: stops, colorLevel: 'truecolor', shimmerStep: 0 });

        expect(shimmer).not.toBe(still);
        expect(shimmer.slice(shimmer.indexOf('█') + 1)).toBe(still.slice(still.indexOf('█') + 1));
    });
});

describe('parseBarGradient', () => {
    it('reads traffic, preset names and specs, and off', () => {
        expect(parseBarGradient('traffic')).toHaveLength(3);
        expect(parseBarGradient('atlas')).toHaveLength(3);
        expect(parseBarGradient('gradient:ff0000-0000ff')).toHaveLength(2);
        expect(parseBarGradient('off')).toBeNull();
        expect(parseBarGradient(undefined)).toBeNull();
        expect(parseBarGradient('nonsense')).toBeNull();
    });
});

describe('resolveBarConfig', () => {
    const item = (metadata?: Record<string, string>) => ({ id: 'b', type: 'context-bar', metadata });

    it('takes the widget\'s choices, then the global ones, then the mode\'s style', () => {
        expect(resolveBarConfig(item(), DEFAULT_SETTINGS, 'line')).toEqual({ style: 'line', gradient: null, animate: false });

        const global = { ...DEFAULT_SETTINGS, barStyle: 'dots' as const, barGradient: 'traffic', barAnimate: true };
        const fromGlobal = resolveBarConfig(item(), global, 'line');
        expect(fromGlobal.style).toBe('dots');
        expect(fromGlobal.gradient).toHaveLength(3);
        expect(fromGlobal.animate).toBe(true);

        const own = resolveBarConfig(item({ barStyle: 'ascii', barGradient: 'off', barAnimate: 'false' }), global, 'line');
        expect(own).toEqual({ style: 'ascii', gradient: null, animate: false });
    });

    it('ignores an unknown style', () => {
        expect(resolveBarConfig(item({ barStyle: 'wavy' }), DEFAULT_SETTINGS, 'shaded').style).toBe('shaded');
    });
});
