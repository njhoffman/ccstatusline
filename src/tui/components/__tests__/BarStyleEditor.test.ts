import {
    describe,
    expect,
    it
} from 'vitest';

import type { WidgetItem } from '../../../types/Widget';
import {
    applyWidgetBarChoice,
    drawSampleBar,
    getAnimateChoices,
    getGradientChoices,
    getHighlightChoices,
    getReverseChoices,
    getStyleChoices,
    parseTypedGradient,
    parseTypedHighlight,
    readWidgetBarChoice
} from '../BarStyleEditor';

describe('bar style editor', () => {
    const widget: WidgetItem = { id: '1', type: 'context-bar', metadata: { display: 'line' } };

    it('stores only the choices made, and removes inherited ones', () => {
        const styled = applyWidgetBarChoice(widget, { style: 'dots', gradient: 'traffic', animate: false });
        expect(styled.metadata).toEqual({ display: 'line', barStyle: 'dots', barGradient: 'traffic', barAnimate: 'false' });
        expect(readWidgetBarChoice(styled)).toEqual({ style: 'dots', gradient: 'traffic', reverse: undefined, animate: false, highlight: undefined });

        expect(applyWidgetBarChoice(styled, {}).metadata).toEqual({ display: 'line' });
        expect(applyWidgetBarChoice({ id: '2', type: 'context-bar', metadata: { barStyle: 'thin' } }, {}).metadata).toBeUndefined();
    });

    it('reads an unknown stored style as inherited', () => {
        expect(readWidgetBarChoice({ id: '1', type: 'context-bar', metadata: { barStyle: 'wavy' } }).style).toBeUndefined();
    });

    it('offers inherit first, off only per widget, and keeps a custom gradient in the cycle', () => {
        expect(getStyleChoices()[0]).toBeUndefined();
        expect(getGradientChoices('widget', undefined).slice(0, 3)).toEqual([undefined, 'off', 'traffic']);
        expect(getGradientChoices('global', undefined)).not.toContain('off');
        expect(getGradientChoices('global', 'gradient:ff0000-0000ff')).toContain('gradient:ff0000-0000ff');
        expect(getAnimateChoices('widget')).toEqual([undefined, false, 'shimmer', 'bounce', 'pulse', 'flow', 'edge']);
        expect(getAnimateChoices('global')).toEqual([undefined, 'shimmer', 'bounce', 'pulse', 'flow', 'edge']);
        expect(getReverseChoices('widget')).toEqual([undefined, true, false]);
        expect(getReverseChoices('global')).toEqual([undefined, true]);
        expect(getHighlightChoices(undefined)[0]).toBeUndefined();
        expect(getHighlightChoices('123456')).toContain('123456');
    });

    it('stores reverse, the animation and the highlight, and reads an old true as shimmer', () => {
        const styled = applyWidgetBarChoice(widget, { reverse: true, animate: 'pulse', highlight: 'ffd700' });
        expect(styled.metadata).toEqual({ display: 'line', barReverse: 'true', barAnimate: 'pulse', barHighlight: 'ffd700' });
        expect(readWidgetBarChoice(styled)).toEqual({ style: undefined, gradient: undefined, reverse: true, animate: 'pulse', highlight: 'ffd700' });
        expect(readWidgetBarChoice({ id: '1', type: 'context-bar', metadata: { barAnimate: 'true' } }).animate).toBe('shimmer');
    });

    it('takes typed gradient stops and hex highlights, and refuses anything else', () => {
        expect(parseTypedGradient(' #22c55e,#eab308,#ef4444 ')).toBe('#22c55e,#eab308,#ef4444');
        expect(parseTypedGradient('ff0000-0000ff')).toBe('ff0000-0000ff');
        expect(parseTypedGradient('ocean')).toBe('ocean');
        expect(parseTypedGradient('#22c55e')).toBeNull();
        expect(parseTypedGradient('nonsense')).toBeNull();
        expect(parseTypedHighlight('#FFD700')).toBe('ffd700');
        expect(parseTypedHighlight('hex:00e5ff')).toBe('00e5ff');
        expect(parseTypedHighlight('gold')).toBeNull();
    });

    it('draws the sample still, or at an animation step, reversed when asked', () => {
        const still = drawSampleBar({ gradient: 'traffic' }, 3);
        expect(drawSampleBar({ gradient: 'traffic', animate: 'shimmer' }, 3)).not.toBe(still);
        expect(drawSampleBar({ gradient: 'traffic', animate: false }, 3)).toBe(still);
        expect(drawSampleBar({ gradient: 'traffic', reverse: true }, null)).not.toBe(still);
    });
});
