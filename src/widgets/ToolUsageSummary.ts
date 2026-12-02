import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    CustomKeybind,
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';

const TOP_KEY = 'top';
const CYCLE_TOP_ACTION = 'cycle-top';
const DEFAULT_TOP = 3;
const MAX_TOP = 6;

const PREVIEW_COUNTS: Record<string, number> = { Read: 30, Edit: 12, Bash: 5, Grep: 4 };

export function getTopCount(item: WidgetItem): number {
    const value = Number(item.metadata?.[TOP_KEY]);
    return Number.isInteger(value) && value >= 1 && value <= MAX_TOP ? value : DEFAULT_TOP;
}

// MCP tools are named mcp__SERVER__TOOL; the tool part is what reads well
export function shortToolName(name: string): string {
    const match = /^mcp__.+?__(.+)$/.exec(name);
    return match?.[1] ?? name;
}

/** The most-called tools, busiest first, as "Read 30 · Edit 12". */
export function formatToolUsage(counts: Record<string, number>, top: number): string | null {
    const merged = new Map<string, number>();
    for (const [name, count] of Object.entries(counts)) {
        const short = shortToolName(name);
        merged.set(short, (merged.get(short) ?? 0) + count);
    }

    const ranked = [...merged.entries()]
        .filter(([, count]) => count > 0)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, top);
    if (ranked.length === 0) {
        return null;
    }

    return ranked.map(([name, count]) => `${name} ${count}`).join(' · ');
}

export class ToolUsageSummaryWidget implements Widget {
    getDefaultColor(): string { return 'magenta'; }
    getDescription(): string { return 'Shows the tools Claude called most this session, with counts'; }
    getDetails(): string { return 'How many times Claude called each tool in the main conversation this session, busiest first, from the transcript, e.g. "Read 30 · Edit 12 · Bash 5". Subagents\' calls are not counted, and MCP tools show by their tool name alone. Shows nothing before the first tool call.'; }
    getDisplayName(): string { return 'Tool Usage Summary'; }
    getCategory(): string { return 'Session'; }
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return { displayText: this.getDisplayName(), modifierText: `(top ${getTopCount(item)})` };
    }

    getCustomKeybinds(): CustomKeybind[] {
        return [{ key: 'n', label: '(n)umber of tools', action: CYCLE_TOP_ACTION }];
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        if (action !== CYCLE_TOP_ACTION) {
            return null;
        }

        const next = getTopCount(item) % MAX_TOP + 1;
        return { ...item, metadata: { ...item.metadata, [TOP_KEY]: String(next) } };
    }

    render(item: WidgetItem, context: RenderContext, _settings: Settings): string | null {
        const counts = context.isPreview ? PREVIEW_COUNTS : context.toolCounts;
        return counts ? formatToolUsage(counts, getTopCount(item)) : null;
    }

    supportsRawValue(): boolean { return false; }
    supportsColors(_item: WidgetItem): boolean { return true; }
}
