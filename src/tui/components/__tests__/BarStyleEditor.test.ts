import {
    describe,
    expect,
    it
} from 'vitest';

import type { WidgetItem } from '../../../types/Widget';
import {
    applyWidgetBarChoice,
    getAnimateChoices,
    getGradientChoices,
    getStyleChoices,
    readWidgetBarChoice
} from '../BarStyleEditor';

describe('bar style editor', () => {
    const widget: WidgetItem = { id: '1', type: 'context-bar', metadata: { display: 'line' } };

    it('stores only the choices made, and removes inherited ones', () => {
        const styled = applyWidgetBarChoice(widget, { style: 'dots', gradient: 'traffic', animate: false });
        expect(styled.metadata).toEqual({ display: 'line', barStyle: 'dots', barGradient: 'traffic', barAnimate: 'false' });
        expect(readWidgetBarChoice(styled)).toEqual({ style: 'dots', gradient: 'traffic', animate: false });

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
        expect(getAnimateChoices('widget')).toEqual([undefined, true, false]);
        expect(getAnimateChoices('global')).toEqual([undefined, true]);
    });
});
