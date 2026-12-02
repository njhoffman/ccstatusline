import {
    afterEach,
    describe,
    expect,
    it,
    vi
} from 'vitest';

import type { WidgetItem } from '../../types';
import { DEFAULT_SETTINGS } from '../../types/Settings';
import * as activeSubagents from '../../utils/active-subagents';
import { getWidget } from '../../utils/widgets';
import {
    ActiveSubagentsWidget,
    formatActiveSubagents
} from '../ActiveSubagents';

const item: WidgetItem = { id: 'agents', type: 'active-subagents' };
const widget = new ActiveSubagentsWidget();

describe('formatActiveSubagents', () => {
    it('counts agents, and nothing at zero', () => {
        expect(formatActiveSubagents(1, false)).toBe('1 agent');
        expect(formatActiveSubagents(3, false)).toBe('3 agents');
        expect(formatActiveSubagents(3, true)).toBe('3');
        expect(formatActiveSubagents(0, false)).toBeNull();
        expect(formatActiveSubagents(0, true)).toBeNull();
    });
});

describe('ActiveSubagentsWidget', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('counts the session\'s running subagents', () => {
        const count = vi.spyOn(activeSubagents, 'countActiveSubagents').mockReturnValue(2);

        expect(widget.render(item, { data: { transcript_path: '/t/session.jsonl' } }, DEFAULT_SETTINGS)).toBe('2 agents');
        expect(count).toHaveBeenCalledWith('/t/session.jsonl');
    });

    it('shows nothing without a transcript', () => {
        expect(widget.render(item, { data: {} }, DEFAULT_SETTINGS)).toBeNull();
    });

    it('shows a sample in the preview, and is registered', () => {
        expect(widget.render(item, { isPreview: true }, DEFAULT_SETTINGS)).toBe('2 agents');
        expect(getWidget('active-subagents')).toBeInstanceOf(ActiveSubagentsWidget);
    });
});
