import {
    Box,
    Text,
    useInput
} from 'ink';
import React, { useState } from 'react';

import type {
    CustomKeybind,
    WidgetItem
} from '../../types/Widget';
import {
    shouldInsertInput,
    withVimArrows
} from '../../utils/input-guards';

export const EDIT_WIDTH_ACTION = 'edit-width';

const WIDTH_KEYBIND: CustomKeybind = { key: 'W', label: '(W)idth…', action: EDIT_WIDTH_ACTION };

export function getWidthKeybind(): CustomKeybind {
    return WIDTH_KEYBIND;
}

type Align = 'left' | 'center' | 'right';
type Ellipsis = 'end' | 'start' | 'none';

interface WidthDraft {
    minWidth: string;
    sticky: boolean;
    align: Align;
    maxWidth: string;
    ellipsis: Ellipsis;
}

type Row = 'minWidth' | 'sticky' | 'align' | 'maxWidth' | 'ellipsis';

const ALIGNS: Align[] = ['left', 'center', 'right'];
const ELLIPSES: Ellipsis[] = ['end', 'start', 'none'];

function toDraft(widget: WidgetItem): WidthDraft {
    return {
        minWidth: widget.minWidth ? String(widget.minWidth) : '',
        sticky: widget.stickyWidth === true,
        align: widget.widthAlign ?? 'left',
        maxWidth: widget.maxWidth ? String(widget.maxWidth) : '',
        ellipsis: widget.ellipsis ?? 'end'
    };
}

/**
 * The widget with the draft's width options; options left at their defaults
 * (or with nothing to apply to) are removed rather than stored.
 */
export function applyWidthDraft(widget: WidgetItem, draft: WidthDraft, editsMaxWidth: boolean): WidgetItem {
    const { minWidth: _min, stickyWidth: _sticky, widthAlign: _align, ellipsis: _ellipsis, ...rest } = widget;
    const result: WidgetItem = { ...rest };

    const minWidth = Number.parseInt(draft.minWidth, 10);
    if (minWidth > 0) {
        result.minWidth = minWidth;
    }
    if (draft.sticky) {
        result.stickyWidth = true;
    }
    if ((result.minWidth || result.stickyWidth) && draft.align !== 'left') {
        result.widthAlign = draft.align;
    }

    if (editsMaxWidth) {
        const maxWidth = Number.parseInt(draft.maxWidth, 10);
        if (maxWidth > 0) {
            result.maxWidth = maxWidth;
            if (draft.ellipsis !== 'end') {
                result.ellipsis = draft.ellipsis;
            }
        } else {
            delete result.maxWidth;
        }
    } else if (widget.ellipsis) {
        result.ellipsis = widget.ellipsis;
    }

    return result;
}

const ALIGN_HINTS: Record<Align, string> = {
    left: 'after the text (left-aligned)',
    center: 'on both sides, split evenly (centered)',
    right: 'before the text (right-aligned)'
};

export interface WidthEditorProps {
    widget: WidgetItem;
    // False for a widget that cuts to its maximum width itself, with its own key
    editsMaxWidth: boolean;
    onComplete: (updatedWidget: WidgetItem) => void;
    onCancel: () => void;
}

export const WidthEditor: React.FC<WidthEditorProps> = ({ widget, editsMaxWidth, onComplete, onCancel }) => {
    const [draft, setDraft] = useState<WidthDraft>(() => toDraft(widget));
    const rows: Row[] = editsMaxWidth
        ? ['minWidth', 'sticky', 'align', 'maxWidth', 'ellipsis']
        : ['minWidth', 'sticky', 'align'];
    const [rowIndex, setRowIndex] = useState(0);
    const row = rows[rowIndex] ?? 'minWidth';

    useInput((input, rawKey) => {
        const key = withVimArrows(input, rawKey);
        if (key.return) {
            onComplete(applyWidthDraft(widget, draft, editsMaxWidth));
            return;
        }
        if (key.escape) {
            onCancel();
            return;
        }
        if (key.upArrow || key.downArrow) {
            setRowIndex((rowIndex + (key.downArrow ? 1 : rows.length - 1)) % rows.length);
            return;
        }

        if (row === 'minWidth' || row === 'maxWidth') {
            const value = draft[row];
            if (key.backspace || key.delete) {
                setDraft({ ...draft, [row]: value.slice(0, -1) });
            } else if (shouldInsertInput(input, key) && /^\d$/.test(input) && value.length < 3) {
                setDraft({ ...draft, [row]: value + input });
            }
            return;
        }

        const change = key.leftArrow || key.rightArrow || input === ' ';
        if (!change) {
            return;
        }
        if (row === 'sticky') {
            setDraft({ ...draft, sticky: !draft.sticky });
        } else if (row === 'align') {
            const step = key.leftArrow ? ALIGNS.length - 1 : 1;
            const next = ALIGNS[(ALIGNS.indexOf(draft.align) + step) % ALIGNS.length] ?? 'left';
            setDraft({ ...draft, align: next });
        } else {
            const step = key.leftArrow ? ELLIPSES.length - 1 : 1;
            const next = ELLIPSES[(ELLIPSES.indexOf(draft.ellipsis) + step) % ELLIPSES.length] ?? 'end';
            setDraft({ ...draft, ellipsis: next });
        }
    });

    const values: Record<Row, string> = {
        minWidth: draft.minWidth || 'none',
        sticky: draft.sticky ? 'on' : 'off',
        align: draft.align,
        maxWidth: draft.maxWidth || 'none',
        ellipsis: draft.ellipsis
    };
    const labels: Record<Row, string> = {
        minWidth: 'Minimum width',
        sticky: 'Sticky width',
        align: 'Padding goes',
        maxWidth: 'Maximum width',
        ellipsis: 'Cut at'
    };
    const hints: Record<Row, string> = {
        minWidth: 'digits set it, Backspace clears it',
        sticky: 'pads to the widest it has been lately; blank space while it shows nothing',
        align: ALIGN_HINTS[draft.align],
        maxWidth: 'digits set it, Backspace clears it',
        ellipsis: 'which end is cut, with "..."'
    };

    return (
        <Box flexDirection='column'>
            <Text bold>Width</Text>
            <Text dimColor>↑↓ select, ←→ or Space change, digits set a width, Enter save, ESC cancel</Text>
            <Box marginTop={1} flexDirection='column'>
                {rows.map(name => (
                    <Text key={name}>
                        {name === row ? '▶ ' : '  '}
                        {`${labels[name]}: `}
                        <Text bold={name === row}>{values[name]}</Text>
                        {name === row ? <Text dimColor>{`  ${hints[name]}`}</Text> : null}
                    </Text>
                ))}
            </Box>
            {editsMaxWidth ? null : <Text dimColor>This widget sets its maximum width with (w).</Text>}
        </Box>
    );
};
