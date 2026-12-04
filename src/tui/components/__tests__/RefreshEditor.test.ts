import {
    describe,
    expect,
    it
} from 'vitest';

import { applyRefreshInput } from '../RefreshEditor';

describe('applyRefreshInput', () => {
    const widget = { id: 'a', type: 'git-branch', metadata: { refreshSeconds: '30' } };

    it('sets whole seconds, and an empty field follows the global interval', () => {
        expect(applyRefreshInput(widget, '2')?.metadata).toEqual({ refreshSeconds: '2' });
        expect(applyRefreshInput(widget, '')).toEqual({ id: 'a', type: 'git-branch' });
    });

    it('turns down values out of range', () => {
        expect(applyRefreshInput(widget, '0')).toBeNull();
        expect(applyRefreshInput(widget, '4000')).toBeNull();
    });
});
