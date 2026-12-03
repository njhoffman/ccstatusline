import React from 'react';
import {
    describe,
    expect,
    it,
    vi
} from 'vitest';

import type { WidgetItem } from '../../../types/Widget';
import { getVisibleText } from '../../../utils/ansi';
import { USED_PERCENT_PRESET } from '../../../utils/threshold-colors';
import {
    KEYS,
    renderComponent
} from '../../__tests__/helpers/render-component';
import {
    ThresholdEditor,
    addDraftStop,
    readDraftStops,
    renderThresholdScale,
    toThresholdDraft
} from '../ThresholdEditor';

const WIDGET: WidgetItem = { id: '1', type: 'context-percentage' };

function setUp(widget: WidgetItem = WIDGET, preset = USED_PERCENT_PRESET) {
    const onComplete = vi.fn();
    const onCancel = vi.fn();
    const editor = renderComponent(
        <ThresholdEditor
            widget={widget}
            preset={preset}
            colorLevel='truecolor'
            onComplete={onComplete}
            onCancel={onCancel}
        />
    );
    return { editor, onComplete, onCancel };
}

function savedMetadata(onComplete: ReturnType<typeof vi.fn>): Record<string, string> | undefined {
    const item = onComplete.mock.calls[0]?.[0] as WidgetItem | undefined;
    return item?.metadata;
}

describe('threshold drafts', () => {
    it('reads the stops with numbers, sorted', () => {
        const draft = { blend: false, stops: [{ value: '80', color: 'red' }, { value: '', color: 'blue' }, { value: '-', color: 'cyan' }, { value: '2.5', color: 'green' }] };
        expect(readDraftStops(draft)).toEqual([{ value: 2.5, color: 'green' }, { value: 80, color: 'red' }]);
    });

    it('adds a stop halfway to the next, or 10 past the last', () => {
        const draft = toThresholdDraft(USED_PERCENT_PRESET, false);
        expect(addDraftStop(draft, 0).stops[1]?.value).toBe('25');
        expect(addDraftStop(draft, 2).stops[3]?.value).toBe('90');
        expect(addDraftStop(toThresholdDraft([], false), -1).stops).toEqual([{ value: '0', color: 'green' }]);
    });

    it('draws a scale in the stops\' colors, and nothing without stops', () => {
        // Hex colors, as named ones draw nothing at the tests' chalk level
        const scale = renderThresholdScale([{ value: 0, color: 'hex:00ff00' }, { value: 5, color: 'hex:ff0000' }], false, 'truecolor', 10);
        expect(getVisibleText(scale)).toBe('█'.repeat(10));
        expect(scale).toContain('\x1b[38;2;0;255;0m');
        expect(scale).toContain('\x1b[38;2;255;0;0m');
        expect(renderThresholdScale([], false, 'truecolor')).toBe('');
    });
});

describe('ThresholdEditor', () => {
    it('starts from the preset when the item has no stops, and saves it on Enter', async () => {
        const { editor, onComplete } = setUp();

        try {
            await editor.waitForFrame('from 80  red');
            await editor.pressKeyAndExpect(KEYS.enter, () => {
                expect(savedMetadata(onComplete)).toEqual({ thresholds: '0:green,50:yellow,80:red' });
            });
        } finally {
            editor.cleanup();
        }
    });

    it('starts from the item\'s own stops and blend', async () => {
        const { editor } = setUp({ ...WIDGET, metadata: { thresholds: '10:blue,20:cyan', thresholdBlend: 'true' } });

        try {
            await editor.waitForFrame('from 20  cyan');
            await editor.waitForFrame('Between stops: blend');
        } finally {
            editor.cleanup();
        }
    });

    it('replaces a value with the first digit typed and keeps the stops sorted on save', async () => {
        const { editor, onComplete } = setUp();

        try {
            await editor.waitForFrame('from 0  green');
            await editor.pressKey('9', 'from 9  green');
            await editor.pressKey('5', 'from 95  green');
            await editor.pressKeyAndExpect(KEYS.enter, () => {
                expect(savedMetadata(onComplete)).toEqual({ thresholds: '50:yellow,80:red,95:green' });
            });
        } finally {
            editor.cleanup();
        }
    });

    it('cycles a stop\'s color, adds and deletes stops and toggles blend', async () => {
        const { editor, onComplete } = setUp();

        try {
            await editor.waitForFrame('from 0  green');
            await editor.pressKey('l', 'from 0  yellow');
            await editor.pressKey('a', 'from 25');
            await editor.pressKey('d', 'from 0  yellow');
            await editor.pressKey('b', 'Between stops: blend');
            await editor.pressKeyAndExpect(KEYS.enter, () => {
                expect(savedMetadata(onComplete)).toEqual({ thresholds: '0:yellow,50:yellow,80:red', thresholdBlend: 'true' });
            });
        } finally {
            editor.cleanup();
        }
    });

    it('clears every stop with x, which removes the thresholds', async () => {
        const { editor, onComplete } = setUp({ ...WIDGET, metadata: { thresholds: '10:blue', label: 'C ' } });

        try {
            await editor.waitForFrame('from 10  blue');
            await editor.pressKey('x', 'No stops');
            await editor.pressKeyAndExpect(KEYS.enter, () => {
                expect(savedMetadata(onComplete)).toEqual({ label: 'C ' });
            });
        } finally {
            editor.cleanup();
        }
    });

    it('restores the preset with p and cancels on ESC', async () => {
        const { editor, onCancel } = setUp({ ...WIDGET, metadata: { thresholds: '10:blue' } });

        try {
            await editor.waitForFrame('from 10  blue');
            await editor.pressKey('p', 'from 50  yellow');
            await editor.pressKeyAndExpect(KEYS.escape, () => {
                expect(onCancel).toHaveBeenCalled();
            });
        } finally {
            editor.cleanup();
        }
    });
});
