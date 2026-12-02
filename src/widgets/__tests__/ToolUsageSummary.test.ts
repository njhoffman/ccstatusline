import {
    describe,
    expect,
    it
} from 'vitest';

import type {
    RenderContext,
    WidgetItem
} from '../../types';
import { DEFAULT_SETTINGS } from '../../types/Settings';
import { getWidget } from '../../utils/widgets';
import {
    ToolUsageSummaryWidget,
    formatToolUsage,
    getTopCount,
    shortToolName
} from '../ToolUsageSummary';

const item: WidgetItem = { id: 'tools', type: 'tool-usage-summary' };
const widget = new ToolUsageSummaryWidget();

function render(widgetItem: WidgetItem, context: RenderContext): string | null {
    return widget.render(widgetItem, context, DEFAULT_SETTINGS);
}

describe('formatToolUsage', () => {
    it('lists the busiest tools first, ties by name', () => {
        expect(formatToolUsage({ Bash: 5, Read: 30, Edit: 12, Grep: 5, Glob: 1 }, 4)).toBe('Read 30 · Edit 12 · Bash 5 · Grep 5');
    });

    it('shortens MCP tools to their tool name and adds up names that meet', () => {
        expect(shortToolName('mcp__github__create_issue')).toBe('create_issue');
        expect(shortToolName('mcp__claude_ai_Docs__read')).toBe('read');
        expect(shortToolName('Read')).toBe('Read');
        expect(formatToolUsage({ mcp__a__search: 2, mcp__b__search: 3, Read: 4 }, 3)).toBe('search 5 · Read 4');
    });

    it('is null without any calls', () => {
        expect(formatToolUsage({}, 3)).toBeNull();
        expect(formatToolUsage({ Read: 0 }, 3)).toBeNull();
    });
});

describe('ToolUsageSummaryWidget', () => {
    const counts = { Read: 30, Edit: 12, Bash: 5, Grep: 4 };

    it('shows the top 3 by default', () => {
        expect(render(item, { toolCounts: counts })).toBe('Read 30 · Edit 12 · Bash 5');
    });

    it('shows as many tools as set', () => {
        expect(render({ ...item, metadata: { top: '1' } }, { toolCounts: counts })).toBe('Read 30');
        expect(getTopCount({ ...item, metadata: { top: '9' } })).toBe(3);
    });

    it('cycles the number of tools from 1 to 6 with (n)', () => {
        let current = item;
        const seen: number[] = [];
        for (let step = 0; step < 6; step++) {
            current = widget.handleEditorAction('cycle-top', current) ?? current;
            seen.push(getTopCount(current));
        }
        expect(seen).toEqual([4, 5, 6, 1, 2, 3]);
        expect(widget.getEditorDisplay(current).modifierText).toBe('(top 3)');
        expect(widget.handleEditorAction('other', item)).toBeNull();
    });

    it('shows nothing before any tool call', () => {
        expect(render(item, { toolCounts: {} })).toBeNull();
        expect(render(item, { toolCounts: null })).toBeNull();
        expect(render(item, {})).toBeNull();
    });

    it('shows a sample in the preview, and is registered', () => {
        expect(render(item, { isPreview: true })).toBe('Read 30 · Edit 12 · Bash 5');
        expect(getWidget('tool-usage-summary')).toBeInstanceOf(ToolUsageSummaryWidget);
    });
});
