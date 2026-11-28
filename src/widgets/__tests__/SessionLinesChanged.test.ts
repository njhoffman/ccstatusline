import {
    describe,
    expect,
    it
} from 'vitest';

import type { RenderContext } from '../../types/RenderContext';
import { DEFAULT_SETTINGS } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import { getWidget } from '../../utils/widgets';
import { SessionLinesChangedWidget } from '../SessionLinesChanged';
import { setSlotSymbol } from '../shared/symbol-override';

function render(cost: Record<string, unknown> | undefined, item: Partial<WidgetItem> = {}, isPreview = false): string | null {
    const context: RenderContext = {
        isPreview,
        data: cost === undefined ? {} : { cost }
    };

    return new SessionLinesChangedWidget().render(
        { id: '1', type: 'session-lines-changed', ...item },
        context,
        DEFAULT_SETTINGS
    );
}

describe('SessionLinesChangedWidget', () => {
    it('shows the lines added and removed', () => {
        expect(render({ total_lines_added: 156, total_lines_removed: 23 })).toBe('(+156,-23)');
    });

    it('drops the parentheses in raw value mode', () => {
        expect(render({ total_lines_added: 156, total_lines_removed: 23 }, { rawValue: true })).toBe('+156,-23');
    });

    it.each([
        ['no cost data', undefined],
        ['cost data without line counts', { total_cost_usd: 1.5 }]
    ])('shows nothing with %s', (_label, cost) => {
        expect(render(cost)).toBeNull();
    });

    it('counts a missing count as 0 when the other is reported', () => {
        expect(render({ total_lines_added: 12 })).toBe('(+12,-0)');
        expect(render({ total_lines_removed: 4 })).toBe('(+0,-4)');
    });

    it('shows zero counts unless the zero state is hidden', () => {
        const zero = { total_lines_added: 0, total_lines_removed: 0 };

        expect(render(zero)).toBe('(+0,-0)');
        expect(render(zero, { metadata: { hide: 'zero' } })).toBeNull();
        expect(render({ total_lines_added: 0, total_lines_removed: 1 }, { metadata: { hide: 'zero' } })).toBe('(+0,-1)');
    });

    it('uses custom glyphs, and none for a blanked one', () => {
        const widget = new SessionLinesChangedWidget();
        const item: WidgetItem = { id: '1', type: 'session-lines-changed', metadata: { symbolInsertions: '', symbolDeletions: '−' } };

        expect(render({ total_lines_added: 3, total_lines_removed: 2 }, item)).toBe('(3,−2)');
        expect(widget.getCustomKeybinds().map(keybind => keybind.key)).toEqual(['g']);
    });

    it('shares its glyph settings with Git Changes', () => {
        const gitChanges = getWidget('git-changes');
        const item = setSlotSymbol({ id: '1', type: 'git-changes' }, { id: 'symbolInsertions', label: 'Insertions', defaultSymbol: '+' }, '▲');

        expect(gitChanges).not.toBeNull();
        expect(render({ total_lines_added: 5, total_lines_removed: 1 }, { metadata: item.metadata })).toBe('(▲5,-1)');
    });

    it('shows sample counts in the preview', () => {
        expect(render(undefined, {}, true)).toBe('(+156,-23)');
    });

    it('is registered under the Session category', () => {
        const widget = getWidget('session-lines-changed');

        expect(widget).toBeInstanceOf(SessionLinesChangedWidget);
        expect(widget?.getCategory()).toBe('Session');
        expect(widget?.supportsRawValue()).toBe(true);
        expect(widget?.getHideableStates?.().map(state => state.key)).toEqual(['zero']);
    });
});
