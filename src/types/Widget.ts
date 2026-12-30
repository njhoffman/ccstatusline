import { z } from 'zod';

import { NumberFormatSchema } from './NumberFormat';
import type { RenderContext } from './RenderContext';
import type { Settings } from './Settings';

// Widget item schema - accepts any string type for forward compatibility
const KnownWidgetItemSchema = z.object({
    id: z.string(),
    type: z.string(),
    color: z.string().optional(),
    backgroundColor: z.string().optional(),
    bold: z.boolean().optional(),
    dim: z.union([z.boolean(), z.literal('parens')]).optional(),
    numberFormat: NumberFormatSchema.optional(),
    character: z.string().optional(),
    rawValue: z.boolean().optional(),
    customText: z.string().optional(),
    customSymbol: z.string().optional(),
    commandPath: z.string().optional(),
    // Whole columns; older settings with a fraction or a negative read as the nearest valid width
    maxWidth: z.number().transform(value => Math.max(0, Math.floor(value))).optional(),
    // Width options that stop a widget changing width between renders: pad to
    // at least minWidth, or to the widest it has been lately (stickyWidth),
    // on the side widthAlign leaves (split between both sides for center); cut
    // past maxWidth at the ellipsis end
    minWidth: z.number().int().min(0).optional(),
    stickyWidth: z.boolean().optional(),
    widthAlign: z.enum(['left', 'center', 'right']).optional(),
    ellipsis: z.enum(['end', 'start', 'none']).optional(),
    preserveColors: z.boolean().optional(),
    timeout: z.number().optional(),
    merge: z.union([z.boolean(), z.literal('no-padding')]).optional(),
    excludeFromAutoAlign: z.boolean().optional(),
    metadata: z.record(z.string(), z.string()).optional()
});

// Inferred types from Zod schemas
// Parsing keeps an item's keys this version doesn't know, so a save keeps them
export const WidgetItemSchema = KnownWidgetItemSchema.loose();

export type WidgetItem = z.infer<typeof KnownWidgetItemSchema>;
export type WidgetItemType = string; // Allow any string for forward compatibility

// A threshold color stop: from this value up (to the next stop), the item
// shows this color. See src/utils/threshold-colors.ts
export interface ThresholdStop {
    value: number;
    color: string;
}

export interface WidgetEditorDisplay {
    displayText: string;
    modifierText?: string;
}

// A condition under which a widget can hide instead of rendering placeholder
// output (e.g. 'no-git', 'zero'). Stored in metadata.hide as a comma-separated
// list of enabled state keys; defaultEnabled states apply when metadata.hide is absent.
export interface HideableState {
    key: string;
    label: string;
    defaultEnabled?: boolean;
}

export interface Widget {
    getDefaultColor(): string;
    getDescription(): string;
    // What the value represents and why it is worth watching, shown under the
    // description while the widget is selected in the editor and picker
    getDetails?(): string;
    getDisplayName(): string;
    getCategory(): string;
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay;
    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null;
    getCustomKeybinds?(item?: WidgetItem): CustomKeybind[];
    // The item lets a widget default a state from its other settings
    getHideableStates?(item?: WidgetItem): HideableState[];
    // Whether render() applies item.maxWidth itself (to a part of its text,
    // or keeping a link whole), so the general width pass leaves it alone
    handlesMaxWidth?(): boolean;
    renderEditor?(props: WidgetEditorProps): React.ReactElement | null;
    supportsRawValue(): boolean;
    supportsColors(item: WidgetItem): boolean;
    // Whether the widget renders a number whose precision can be overridden.
    // Gates the items editor's precision keybind; widgets that omit it are
    // treated as non-numeric.
    supportsNumberFormat?(): boolean;
    // The label prepended when raw value is off, for the item's current mode.
    // Declaring it opts the widget into the items editor's label override,
    // which stores the replacement in metadata.label. Return undefined when
    // the current mode has no editable label.
    getLabelPrefix?(item: WidgetItem): string | undefined;
    handleEditorAction?(action: string, item: WidgetItem): WidgetItem | null;
    // The number the widget shows, in the units it shows it (a percentage as
    // 0-100, dollars, tokens, tokens per second, minutes, a count), after any
    // used/remaining flip; the preview's sample when context.isPreview.
    // Threshold colors compare it against their stops.
    getNumericValue?(context: RenderContext, item: WidgetItem): number | null;
    // Declaring it opts the widget into threshold colors (the items editor's
    // T key); it needs getNumericValue too. The stops the editor starts from
    // when the item has none yet: [] for no preset.
    getThresholdPreset?(item: WidgetItem): ThresholdStop[];
    /**
     * When true for the given item, the widget's rendered output already
     * contains its own ANSI foreground codes and the renderer must not apply
     * theme/item foreground colors on top of it. Global foreground overrides
     * still take precedence (see custom-command's preserve-colors mode).
     */
    preservesRenderedColors?(item: WidgetItem): boolean;
    /**
     * When true for the given item, the widget's rendered output colors some
     * runs of its text itself, each starting with a foreground code and ending
     * with `\x1b[39m`, and leaves the rest of its foreground to the renderer.
     * The renderer colors the text as it would any widget's (Powerline theme,
     * item color or gradient, default color) and returns to that color after
     * each run, so the runs keep theirs. A global foreground override still
     * wins and strips the runs' colors. Unlike preservesRenderedColors, which
     * leaves the widget's whole foreground alone.
     */
    colorsOnlyItsRuns?(item: WidgetItem): boolean;
    /**
     * Whether the widget can draw a progress bar, so the line editor offers
     * the bar style editor (B) for it.
     */
    hasProgressBar?(): boolean;
}

export interface WidgetEditorProps {
    widget: WidgetItem;
    onComplete: (updatedWidget: WidgetItem) => void;
    onCancel: () => void;
    action?: string;
    /** The settings being edited, for editors that depend on them (e.g. the color level). */
    settings?: Settings;
}

export interface CustomKeybind {
    key: string;
    label: string;
    action: string;
}
