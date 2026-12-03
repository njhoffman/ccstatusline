import {
    describe,
    expect,
    it
} from 'vitest';

import { DEFAULT_SETTINGS } from '../../../types/Settings';
import { SHIMMER_STEP_MS } from '../../../utils/bar-style';
import { renderStyledBar } from '../styled-bar';

describe('renderStyledBar in the preview', () => {
    const item = { id: 'b', type: 'context-bar', metadata: { barAnimate: 'pulse' } };
    const settings = { ...DEFAULT_SETTINGS, colorLevel: 3 as const };
    const draw = (previewNow?: number) => renderStyledBar(60, { item, settings, context: { isPreview: true, previewNow } }, { width: 5, modeStyle: 'block' });

    it('stays still without the preview clock', () => {
        expect(draw()).toBe('███░░');
    });

    it('animates on the clock the preview passes in, as if the bar were moving', () => {
        // Pulse is bright at step 3 of its six
        expect(draw(3 * SHIMMER_STEP_MS)).toBe('\x1b[97m███\x1b[39m░░');
        expect(draw(0)).toBe('███░░');
    });
});
