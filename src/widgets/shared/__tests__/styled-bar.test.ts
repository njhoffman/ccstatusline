import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi
} from 'vitest';

import type { RenderContext } from '../../../types/RenderContext';
import { DEFAULT_SETTINGS } from '../../../types/Settings';
import * as barActivity from '../../../utils/bar-activity';
import {
    renderStyledBar,
    resetBarTicksThisRun
} from '../styled-bar';

const settings = { ...DEFAULT_SETTINGS, colorLevel: 3 as const };
// Pulse is bright at steps 2 to 4 of its six: 0, .2, .4, .6, .4, .2
const BRIGHT = '\x1b[97m███\x1b[39m░░';
const STILL = '███░░';

describe('renderStyledBar in the preview', () => {
    const item = { id: 'b', type: 'context-bar', metadata: { barAnimate: 'pulse' } };
    const draw = (context: RenderContext, metadata: Record<string, string> = {}) => renderStyledBar(
        60,
        { item: { ...item, metadata: { ...item.metadata, ...metadata } }, settings, context: { isPreview: true, ...context } },
        { width: 5, modeStyle: 'block' }
    );

    it('stays still without the preview draw count', () => {
        expect(draw({})).toBe(STILL);
    });

    it('animates on the draws the preview counts, as if the bar were moving', () => {
        expect(draw({ previewTicks: 3 })).toBe(BRIGHT);
        expect(draw({ previewTicks: 0 })).toBe(STILL);
    });

    it('moves a step per draw at normal speed, two when fast, one every other draw when slow', () => {
        // Step 3 is bright, step 6 wraps to 0
        expect(draw({ previewTicks: 3 }, { barSpeed: 'fast' })).toBe(STILL);
        expect(draw({ previewTicks: 6 }, { barSpeed: 'slow' })).toBe(BRIGHT);
        expect(draw({ previewTicks: 7 }, { barSpeed: 'slow' })).toBe(BRIGHT);
    });

    it('takes the global speed when the widget sets none', () => {
        const context: RenderContext = { isPreview: true, previewTicks: 3 };
        const bar = renderStyledBar(60, { item, settings: { ...settings, barSpeed: 'fast' }, context }, { width: 5, modeStyle: 'block' });
        expect(bar).toBe(STILL);
    });

    it('draws at the width the preview tries', () => {
        expect(draw({ previewBarWidth: 10 })).toBe('██████░░░░');
    });
});

describe('renderStyledBar on the status line', () => {
    const item = { id: 'bar-1', type: 'context-bar', metadata: { barAnimate: 'pulse' } };
    const context: RenderContext = { data: { session_id: 'session-a' } };
    let draws = 0;

    beforeEach(() => {
        draws = 0;
        resetBarTicksThisRun();
        vi.spyOn(barActivity, 'advanceBarTicks').mockImplementation(() => {
            draws++;
            return draws + 2;
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        resetBarTicksThisRun();
    });

    const draw = (active: boolean) => renderStyledBar(60, { item, settings, context }, { width: 5, modeStyle: 'block', active });

    it('moves by the draws counted for the session, not by the clock', () => {
        // The third draw: count 3 is pulse's bright step
        expect(draw(true)).toBe(BRIGHT);
        expect(draws).toBe(1);
    });

    it('counts a bar drawn twice in one run as one draw', () => {
        draw(true);
        draw(true);
        expect(draws).toBe(1);
        resetBarTicksThisRun();
        draw(true);
        expect(draws).toBe(2);
    });

    it('counts nothing for a still bar', () => {
        expect(draw(false)).toBe(STILL);
        expect(draws).toBe(0);
    });
});
