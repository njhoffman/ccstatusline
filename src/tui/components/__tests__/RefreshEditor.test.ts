import {
    describe,
    expect,
    it
} from 'vitest';

import { applyRefreshInput } from '../RefreshEditor';

describe('applyRefreshInput', () => {
    const widget = { id: 'a', type: 'git-branch', metadata: { refreshSeconds: '30' } };

    it('sets whole seconds, and an empty field follows the global interval', () => {
        expect(applyRefreshInput(widget, '2', false)?.metadata).toEqual({ refreshSeconds: '2' });
        expect(applyRefreshInput(widget, '', false)).toEqual({ id: 'a', type: 'git-branch' });
    });

    it('turns down values out of range', () => {
        expect(applyRefreshInput(widget, '0', false)).toBeNull();
        expect(applyRefreshInput(widget, '4000', true)).toBeNull();
    });

    it('turns rendering on activity on and off, with or without an interval of its own', () => {
        expect(applyRefreshInput(widget, '60', true)?.metadata).toEqual({ refreshSeconds: '60', refreshOnActivity: 'true' });
        expect(applyRefreshInput(widget, '', true)?.metadata).toEqual({ refreshOnActivity: 'true' });
        const on = { ...widget, metadata: { refreshSeconds: '60', refreshOnActivity: 'true' } };
        expect(applyRefreshInput(on, '60', false)?.metadata).toEqual({ refreshSeconds: '60' });
    });
});
