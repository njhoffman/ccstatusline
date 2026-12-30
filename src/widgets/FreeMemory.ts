import { execSync } from 'node:child_process';
import os from 'node:os';

import type { NumberFormat } from '../types/NumberFormat';
import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    ThresholdStop,
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';
import {
    effectiveDecimals,
    renderMagnitude,
    resolveNumberFormat
} from '../utils/number-format';

import { formatRawOrLabeledValue } from './shared/raw-or-labeled';

const LABEL = 'Mem: ';
const GIB = 1024 ** 3;
// The preview's sample: 12.4G used of 16G
const PREVIEW_USED_BYTES = 12.4 * GIB;
const PREVIEW_TOTAL_BYTES = 16 * GIB;

function formatBytes(bytes: number, format: NumberFormat): string {
    const GB = 1024 ** 3;
    const MB = 1024 ** 2;
    const KB = 1024;
    // Promote to the next unit once the smaller-unit value would round up to
    // "1024" at the displayed precision (e.g. 1023.6M -> "1.0G", not "1024M").
    const rollover = 1024 - 0.5 / 10 ** effectiveDecimals(format, 0);

    if (bytes >= MB * rollover)
        return `${renderMagnitude(bytes / GB, format, 1)}G`;
    if (bytes >= KB * rollover)
        return `${renderMagnitude(bytes / MB, format, 0)}M`;
    if (bytes >= KB)
        return `${renderMagnitude(bytes / KB, format, 0)}K`;
    return `${bytes}B`;
}

// Get memory usage like htop does on macOS (Active + Wired)
function getUsedMemoryMacOS(): number | null {
    try {
        const output = execSync('vm_stat', { encoding: 'utf8', windowsHide: true });
        const lines = output.split('\n');

        // Parse page size from first line: "Mach Virtual Memory Statistics: (page size of 16384 bytes)"
        const firstLine = lines[0];
        if (!firstLine)
            return null;

        const pageSizeMatch = /page size of (\d+) bytes/.exec(firstLine);
        const pageSizeString = pageSizeMatch?.[1];
        if (!pageSizeString)
            return null;
        const pageSize = Number.parseInt(pageSizeString, 10);

        // Parse page counts
        let activePages = 0;
        let wiredPages = 0;

        for (const line of lines) {
            const activeMatch = /Pages active:\s+(\d+)/.exec(line);
            const activeValue = activeMatch?.[1];
            if (activeValue)
                activePages = Number.parseInt(activeValue, 10);
            const wiredMatch = /Pages wired down:\s+(\d+)/.exec(line);
            const wiredValue = wiredMatch?.[1];
            if (wiredValue)
                wiredPages = Number.parseInt(wiredValue, 10);
        }

        return (activePages + wiredPages) * pageSize;
    } catch {
        return null;
    }
}

// Used and total memory in bytes; the preview's sample in preview
function getMemory(context: RenderContext): { used: number; total: number } {
    if (context.isPreview) {
        return { used: PREVIEW_USED_BYTES, total: PREVIEW_TOTAL_BYTES };
    }

    const total = os.totalmem();
    // macOS counts used memory like htop does (Active + Wired)
    const used = (os.platform() === 'darwin' ? getUsedMemoryMacOS() : null) ?? (total - os.freemem());
    return { used, total };
}

export class FreeMemoryWidget implements Widget {
    getDefaultColor(): string { return 'cyan'; }
    getDescription(): string { return 'Shows system memory usage (used/total)'; }
    getDetails(): string { return 'System memory in use against the total, as Mem: 12.4G/16G. On macOS in use means active plus wired pages, as htop counts it; elsewhere it is the total less what the system reports free. The number format and threshold colors apply to the used figure.'; }
    getDisplayName(): string { return 'Memory Usage'; }
    getCategory(): string { return 'Environment'; }
    getLabelPrefix(): string { return LABEL; }
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return { displayText: this.getDisplayName() };
    }

    // The used memory in GiB (the G the widget shows), not the total after it
    getNumericValue(context: RenderContext, _item: WidgetItem): number | null {
        return getMemory(context).used / GIB;
    }

    getThresholdPreset(_item: WidgetItem): ThresholdStop[] {
        return [];
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const format = resolveNumberFormat('memory', item, settings);
        const { used, total } = getMemory(context);
        const value = `${formatBytes(used, format)}/${formatBytes(total, format)}`;

        return formatRawOrLabeledValue(item, this.getLabelPrefix(), value);
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
    supportsNumberFormat(): boolean { return true; }
}
