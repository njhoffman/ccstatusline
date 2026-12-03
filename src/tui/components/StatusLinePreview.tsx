import chalk from 'chalk';
import {
    Box,
    Text
} from 'ink';
import React from 'react';

import type { RenderContext } from '../../types/RenderContext';
import type { Settings } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import {
    getVisibleWidth,
    truncateStyledText
} from '../../utils/ansi';
import {
    SHIMMER_STEP_MS,
    hasAnimatedBars
} from '../../utils/bar-style';
import { advanceGlobalPowerlineThemeIndex } from '../../utils/powerline-theme-index';
import {
    calculateMaxWidthsFromPreRendered,
    countPowerlineStartCapSlots,
    preRenderAllWidgets,
    renderStatusLineWithInfo,
    type PreRenderedWidget,
    type RenderResult
} from '../../utils/renderer';
import { advanceGlobalSeparatorIndex } from '../../utils/separator-index';
import { sanitizeTerminalText } from '../../utils/terminal-sanitize';
import { applyThresholdColors } from '../../utils/threshold-colors';
import { applyWidgetWidths } from '../../utils/widget-width';

export interface StatusLinePreviewProps {
    lines: WidgetItem[][];
    terminalWidth: number;
    settings?: Settings;
}

const renderSingleLine = (
    widgets: WidgetItem[],
    terminalWidth: number,
    settings: Settings,
    lineIndex: number,
    globalSeparatorIndex: number,
    globalPowerlineThemeIndex: number,
    globalPowerlineStartCapIndex: number,
    preRenderedWidgets: PreRenderedWidget[],
    preCalculatedMaxWidths: number[],
    previewNow: number | undefined
): RenderResult => {
    // Create render context for preview
    const context: RenderContext = {
        terminalWidth,
        isPreview: true,
        previewNow,
        minimalist: settings.minimalistMode,
        gitCacheTtlSeconds: settings.gitCacheTtlSeconds,
        customCommandCacheTtlSeconds: settings.customCommandCacheTtlSeconds,
        lineIndex,
        globalSeparatorIndex,
        globalPowerlineThemeIndex,
        globalPowerlineStartCapIndex
    };

    return renderStatusLineWithInfo(widgets, settings, context, preRenderedWidgets, preCalculatedMaxWidths);
};

const PREVIEW_LINE_INDENT = '  ';

export function preparePreviewLineForTerminal(line: string, terminalWidth: number): string {
    // Ink's ANSI tokenizer recognizes BEL-terminated hyperlinks, but not ST.
    // After sanitizing, string terminators can only belong to OSC 8 links.
    const printableLine = sanitizeTerminalText(line).replace(/\x1b\\/g, '\x07');
    const availableWidth = Math.max(0, terminalWidth - getVisibleWidth(PREVIEW_LINE_INDENT));
    return truncateStyledText(printableLine, availableWidth, { ellipsis: true });
}

/**
 * The clock animated bars in the preview move on: a new time every animation
 * step while any bar on the lines animates, undefined (still bars) otherwise.
 */
export function usePreviewClock(lines: WidgetItem[][], settings: Settings | undefined): number | undefined {
    const animated = settings ? hasAnimatedBars(lines, settings) : false;
    const [now, setNow] = React.useState<number | undefined>(undefined);
    React.useEffect(() => {
        if (!animated) {
            setNow(undefined);
            return;
        }
        setNow(Date.now());
        const timer = setInterval(() => { setNow(Date.now()); }, SHIMMER_STEP_MS);
        return () => { clearInterval(timer); };
    }, [animated]);
    return animated ? now : undefined;
}

export const StatusLinePreview: React.FC<StatusLinePreviewProps> = ({ lines, terminalWidth, settings }) => {
    const previewNow = usePreviewClock(lines, settings);
    // Render each configured line
    // Pass the full terminal width - the renderer will handle preview adjustments
    const renderedLines = React.useMemo(() => {
        if (!settings)
            return [];

        const previewContext = {
            terminalWidth,
            isPreview: true,
            previewNow,
            minimalist: settings.minimalistMode,
            gitCacheTtlSeconds: settings.gitCacheTtlSeconds,
            customCommandCacheTtlSeconds: settings.customCommandCacheTtlSeconds
        };
        // Items with threshold colors take the color their preview number calls for
        const renderLines = applyThresholdColors(lines, settings, previewContext);

        // Always pre-render all widgets once (for efficiency)
        const preRenderedLines = preRenderAllWidgets(renderLines, settings, previewContext);
        // No session in the editor, so sticky widths stay off here
        applyWidgetWidths(preRenderedLines, { holdMs: 0 });
        const preCalculatedMaxWidths = calculateMaxWidthsFromPreRendered(preRenderedLines, settings);

        let globalSeparatorIndex = 0;
        let globalPowerlineThemeIndex = 0;
        let globalPowerlineStartCapIndex = 0;
        const result: string[] = [];

        for (let i = 0; i < renderLines.length; i++) {
            const lineItems = renderLines[i];
            if (lineItems && lineItems.length > 0) {
                const preRenderedWidgets = preRenderedLines[i] ?? [];
                const renderResult = renderSingleLine(
                    lineItems,
                    terminalWidth,
                    settings,
                    i,
                    globalSeparatorIndex,
                    globalPowerlineThemeIndex,
                    globalPowerlineStartCapIndex,
                    preRenderedWidgets,
                    preCalculatedMaxWidths,
                    previewNow
                );
                result.push(renderResult.line);

                globalSeparatorIndex = advanceGlobalSeparatorIndex(globalSeparatorIndex, lineItems, preRenderedWidgets);
                if (settings.powerline.enabled) {
                    globalPowerlineStartCapIndex += countPowerlineStartCapSlots(lineItems, preRenderedWidgets);
                }
                if (settings.powerline.enabled && settings.powerline.continueThemeAcrossLines) {
                    globalPowerlineThemeIndex = advanceGlobalPowerlineThemeIndex(globalPowerlineThemeIndex, preRenderedWidgets);
                }
            }
        }

        return result;
    }, [lines, terminalWidth, settings, previewNow]);

    return (
        <Box flexDirection='column'>
            <Box borderStyle='round' borderColor='gray' borderDimColor width='100%' paddingLeft={1}>
                <Text>
                    &gt;
                    <Text dimColor> Preview  (ctrl+s to save configuration at any time)</Text>
                </Text>
            </Box>
            {renderedLines.map((line, index) => (
                <Text key={index} wrap='truncate'>
                    {PREVIEW_LINE_INDENT}
                    {preparePreviewLineForTerminal(line, terminalWidth)}
                    {chalk.reset('')}
                </Text>
            ))}
        </Box>
    );
};
