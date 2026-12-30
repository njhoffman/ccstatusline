import {
    describe,
    expect,
    it
} from 'vitest';

import { DEFAULT_SETTINGS } from '../../types/Settings';
import {
    BAR_STYLES,
    drawBar,
    getBarFrame,
    hasAnimatedBars,
    parseBarAnimation,
    parseBarGradient,
    parseBarHighlight,
    resolveBarConfig
} from '../bar-style';

const plain = (text: string) => text.replace(/\x1b\[[0-9;]*m/g, '');

describe('drawBar', () => {
    it('is full only at 100%', () => {
        expect(drawBar(95, { width: 10, style: 'block' })).toBe('█████████░');
        expect(drawBar(99.9, { width: 10, style: 'smooth' })).toBe('█████████▉');
        expect(drawBar(100, { width: 10, style: 'block' })).toBe('██████████');
        expect(drawBar(120, { width: 4, style: 'ascii' })).toBe('####');
    });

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
        // Seven and a half eighths would round up to a whole cell, but the
        // bar is full only at 100%
        expect(drawBar(99.6, { width: 4, style: 'smooth' })).toBe('███▉');
        expect(drawBar(37.4, { width: 4, style: 'smooth' })).toBe('█▌░░');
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

describe('bar animations', () => {
    const plainAt = (animation: 'bounce' | 'pulse' | 'edge' | 'flow' | 'shimmer', step: number, percent = 60) => drawBar(percent, { width: 5, style: 'block', shimmerStep: step, animation });

    it('bounces the bright cell back and forth over the filled part', () => {
        // Three filled cells: 0, 1, 2, 1, 0, ...
        expect(plainAt('bounce', 0)).toBe('\x1b[97m█\x1b[39m██░░');
        expect(plainAt('bounce', 2)).toBe('██\x1b[97m█\x1b[39m░░');
        expect(plainAt('bounce', 3)).toBe('█\x1b[97m█\x1b[39m█░░');
        expect(plainAt('bounce', 4)).toBe(plainAt('bounce', 0));
    });

    it('pulses the whole filled part, bright for half of its cycle', () => {
        expect(plainAt('pulse', 0)).toBe('███░░');
        expect(plainAt('pulse', 3)).toBe('\x1b[97m███\x1b[39m░░');
        expect(plainAt('pulse', 6)).toBe(plainAt('pulse', 0));
    });

    it('flashes only the leading filled cell on every other step', () => {
        expect(plainAt('edge', 0)).toBe('███░░');
        expect(plainAt('edge', 1)).toBe('██\x1b[97m█\x1b[39m░░');
    });

    it('scrolls the gradient with flow, and shimmers without a gradient', () => {
        const stops = parseBarGradient('traffic');
        const at = (step: number) => drawBar(100, { width: 6, style: 'block', gradient: stops, colorLevel: 'truecolor', shimmerStep: step, animation: 'flow' });
        expect(at(0)).toBe(drawBar(100, { width: 6, style: 'block', gradient: stops, colorLevel: 'truecolor' }));
        expect(at(3)).not.toBe(at(0));
        expect(plainAt('flow', 0)).toBe(plainAt('shimmer', 0));
    });

    it('brightens toward the chosen highlight, at 256 colors and up', () => {
        const highlight = { r: 255, g: 215, b: 0 };
        expect(drawBar(60, { width: 5, style: 'block', shimmerStep: 0, highlight, colorLevel: 'truecolor' })).toBe('\x1b[38;2;255;215;0m█\x1b[39m██░░');
        expect(drawBar(60, { width: 5, style: 'block', shimmerStep: 0, highlight, colorLevel: 'ansi16' })).toBe('\x1b[97m█\x1b[39m██░░');
    });

    it('reads stored animate values, true as shimmer', () => {
        expect(parseBarAnimation(true)).toBe('shimmer');
        expect(parseBarAnimation('true')).toBe('shimmer');
        expect(parseBarAnimation('pulse')).toBe('pulse');
        expect(parseBarAnimation('false')).toBe(false);
        expect(parseBarAnimation('wiggle')).toBeUndefined();
        expect(parseBarHighlight('#FFD700')).toEqual({ r: 255, g: 215, b: 0 });
        expect(parseBarHighlight('gold')).toBeNull();
    });

    it('knows when any bar on the lines animates', () => {
        const bar = (metadata?: Record<string, string>) => ({ id: 'b', type: 'context-bar', metadata });
        expect(hasAnimatedBars([[bar()]], {})).toBe(false);
        expect(hasAnimatedBars([[bar({ barAnimate: 'edge' })]], {})).toBe(true);
        expect(hasAnimatedBars([[bar()]], { barAnimate: true })).toBe(true);
        expect(hasAnimatedBars([[bar({ barAnimate: 'false' })]], { barAnimate: 'pulse' })).toBe(false);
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
        expect(resolveBarConfig(item(), DEFAULT_SETTINGS, 'line')).toEqual({ style: 'line', gradient: null, animation: null, highlight: null, speed: 'normal' });

        const global = { ...DEFAULT_SETTINGS, barStyle: 'dots' as const, barGradient: 'traffic', barAnimate: true, barHighlight: 'ffd700' };
        const fromGlobal = resolveBarConfig(item(), global, 'line');
        expect(fromGlobal.style).toBe('dots');
        expect(fromGlobal.gradient).toHaveLength(3);
        expect(fromGlobal.animation).toBe('shimmer');
        expect(fromGlobal.highlight).toEqual({ r: 255, g: 215, b: 0 });

        const own = resolveBarConfig(item({ barStyle: 'ascii', barGradient: 'off', barAnimate: 'false' }), global, 'line');
        expect(own).toEqual({ style: 'ascii', gradient: null, animation: null, highlight: { r: 255, g: 215, b: 0 }, speed: 'normal' });
        expect(resolveBarConfig(item({ barAnimate: 'bounce', barHighlight: '#00e5ff' }), global, 'line')).toMatchObject({ animation: 'bounce', highlight: { r: 0, g: 229, b: 255 } });
    });

    it('reverses the gradient for the widget or globally, the widget\'s choice first', () => {
        const traffic = parseBarGradient('traffic') ?? [];
        const reversed = [...traffic].reverse();
        expect(resolveBarConfig(item({ barGradient: 'traffic', barReverse: 'true' }), DEFAULT_SETTINGS, 'line').gradient).toEqual(reversed);
        const global = { ...DEFAULT_SETTINGS, barGradient: 'traffic', barReverse: true };
        expect(resolveBarConfig(item(), global, 'line').gradient).toEqual(reversed);
        expect(resolveBarConfig(item({ barReverse: 'false' }), global, 'line').gradient).toEqual(traffic);
    });

    it('takes the widget\'s speed, then the global one, then normal; an unknown speed is unset', () => {
        expect(resolveBarConfig(item({ barSpeed: 'fast' }), { ...DEFAULT_SETTINGS, barSpeed: 'slow' }, 'line').speed).toBe('fast');
        expect(resolveBarConfig(item(), { ...DEFAULT_SETTINGS, barSpeed: 'slow' }, 'line').speed).toBe('slow');
        expect(resolveBarConfig(item({ barSpeed: 'warp' }), DEFAULT_SETTINGS, 'line').speed).toBe('normal');
    });

    it('ignores an unknown style', () => {
        expect(resolveBarConfig(item({ barStyle: 'wavy' }), DEFAULT_SETTINGS, 'shaded').style).toBe('shaded');
    });
});

describe('getBarFrame', () => {
    it('moves a frame per draw at normal, two at fast, one every other draw at slow', () => {
        expect([1, 2, 3, 4].map(ticks => getBarFrame(ticks, 'normal'))).toEqual([1, 2, 3, 4]);
        expect([1, 2, 3, 4].map(ticks => getBarFrame(ticks, 'fast'))).toEqual([2, 4, 6, 8]);
        expect([1, 2, 3, 4].map(ticks => getBarFrame(ticks, 'slow'))).toEqual([0, 1, 1, 2]);
    });
});
