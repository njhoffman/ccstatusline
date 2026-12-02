import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';
import { countActiveSubagents } from '../utils/active-subagents';

export function formatActiveSubagents(count: number, raw: boolean): string | null {
    if (count <= 0) {
        return null;
    }
    if (raw) {
        return String(count);
    }
    return count === 1 ? '1 agent' : `${count} agents`;
}

export class ActiveSubagentsWidget implements Widget {
    getDefaultColor(): string { return 'blue'; }
    getDescription(): string { return 'Shows how many subagents are running now'; }
    getDetails(): string { return 'The number of this session\'s subagents still running, from the agent files Claude Code keeps beside the transcript. One that has written nothing for 10 minutes no longer counts, so a session killed mid-run doesn\'t leave a count behind; a subagent waiting that long on one tool call drops out too. Shows nothing when none are running.'; }
    getDisplayName(): string { return 'Active Subagents'; }
    getCategory(): string { return 'Session'; }
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return { displayText: this.getDisplayName() };
    }

    render(item: WidgetItem, context: RenderContext, _settings: Settings): string | null {
        if (context.isPreview) {
            return formatActiveSubagents(2, item.rawValue === true);
        }

        const transcriptPath = context.data?.transcript_path;
        if (!transcriptPath) {
            return null;
        }
        return formatActiveSubagents(countActiveSubagents(transcriptPath), item.rawValue === true);
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(_item: WidgetItem): boolean { return true; }
}
