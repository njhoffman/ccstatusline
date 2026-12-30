import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';
import { getTerminalWidth } from '../utils/terminal';

import { formatRawOrLabeledValue } from './shared/raw-or-labeled';

const LABEL = 'Term: ';

export class TerminalWidthWidget implements Widget {
    getDefaultColor(): string { return 'brightBlack'; }
    getDescription(): string { return 'Shows current terminal width in columns'; }
    getDetails(): string { return 'The width of the terminal in columns, as Term: 142, the width the status line is laid out against before its 5 columns of padding. Shows nothing when the width can\'t be detected; CCSTATUSLINE_WIDTH sets it then.'; }
    getDisplayName(): string { return 'Terminal Width'; }
    getCategory(): string { return 'Environment'; }
    getLabelPrefix(): string { return LABEL; }
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return { displayText: this.getDisplayName() };
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const width = context.terminalWidth ?? getTerminalWidth();
        if (context.isPreview) {
            const detectedWidth = width ?? '??';
            return formatRawOrLabeledValue(item, this.getLabelPrefix(), `${detectedWidth}`);
        } else if (width) {
            return formatRawOrLabeledValue(item, this.getLabelPrefix(), `${width}`);
        }
        return null;
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
}
