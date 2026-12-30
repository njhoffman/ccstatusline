import { getColorLevelString } from '../types/ColorLevel';
import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    CustomKeybind,
    HideableState,
    Widget,
    WidgetEditorDisplay,
    WidgetEditorProps,
    WidgetItem
} from '../types/Widget';
import { applyColors } from '../utils/colors';
import { findDotbareRootCached } from '../utils/dotbare';
import {
    getGitCacheTtlMs,
    isInsideGitWorkTree,
    resolveGitCwd,
    runGit
} from '../utils/git';
import type { IdeLinkMode } from '../utils/hyperlink';
import {
    IDE_LINK_MODES,
    buildIdeFileUrl,
    renderOsc8Link
} from '../utils/hyperlink';
import { findSubprojectDir } from '../utils/subproject';

import {
    DOTBARE_PART,
    withLegacyDotbareColor
} from './shared/dotbare-color';
import { makeModifierText } from './shared/editor-display';
import {
    NO_GIT_HIDEABLE_STATE,
    isHidden
} from './shared/hideable';
import {
    MAX_WIDTH_ACTION,
    applyMaxWidth,
    getMaxWidthKeybind,
    getMaxWidthModifier,
    renderMaxWidthEditor
} from './shared/max-width';
import {
    isMetadataFlagEnabled,
    removeMetadataKeys
} from './shared/metadata';
import {
    isPartColorsEnabled,
    makePartPainter,
    type ColorPart,
    type PartPainter
} from './shared/part-colors';
import { renderPartColorsEditor } from './shared/part-colors-editor';

const IDE_LINK_KEY = 'linkToIDE';
const LEGACY_CURSOR_LINK_KEY = 'linkToCursor';
const TOGGLE_LINK_ACTION = 'toggle-link';
// How a subfolder with its own CLAUDE.md shows: "root (sub)", "sub" alone,
// or not at all. hideSubproject: 'true' is the pre-2.26 off
const SUBPROJECT_KEY = 'subproject';
const HIDE_SUBPROJECT_KEY = 'hideSubproject';
const TOGGLE_SUBPROJECT_ACTION = 'toggle-subproject';
const EDIT_PART_COLORS_ACTION = 'edit-part-colors';
export type SubprojectFormat = 'both' | 'only' | 'off';
const SUBPROJECT_FORMATS: readonly SubprojectFormat[] = ['both', 'only', 'off'];

export const ROOT_DIR_PARTS = {
    root: { key: 'root', label: 'git root', defaultColor: null },
    dotbare: DOTBARE_PART,
    subproject: { key: 'subproject', label: 'subfolder', defaultColor: 'brightCyan' }
} satisfies Record<string, ColorPart>;
const PART_LIST: ColorPart[] = Object.values(ROOT_DIR_PARTS);

export function getSubprojectFormat(item: WidgetItem): SubprojectFormat {
    const value = item.metadata?.[SUBPROJECT_KEY];
    if (value === 'only' || value === 'off') {
        return value;
    }
    return isMetadataFlagEnabled(item, HIDE_SUBPROJECT_KEY) ? 'off' : 'both';
}

const plain: PartPainter = text => text;
const IDE_LINK_LABELS: Record<IdeLinkMode, string> = {
    vscode: 'link-vscode',
    cursor: 'link-cursor',
    zed: 'link-zed'
};

export class GitRootDirWidget implements Widget {
    getDefaultColor(): string { return 'cyan'; }
    getDescription(): string { return 'Shows the git repository root directory name, or the project name in a directory tracked by dotbare, with the subdirectory in parentheses (or alone) when it has its own CLAUDE.md'; }
    getDetails(): string { return 'The name of the repository\'s top-level directory. When the session is in a subfolder with its own CLAUDE.md, that folder follows in parentheses, my-repo (my-tool), or stands alone, or is left out (s). In a directory dotbare tracks it shows the project\'s name in a color of its own. Options: a link that opens the root in VS Code, Cursor or Zed, and a maximum width. Shows (no git) outside a repository.'; }
    getDisplayName(): string { return 'Git Root Dir'; }
    getCategory(): string { return 'Git'; }
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        const ideLinkMode = this.getIdeLinkMode(item);
        const modifiers: string[] = [];
        if (ideLinkMode)
            modifiers.push(IDE_LINK_LABELS[ideLinkMode]);
        const subprojectFormat = getSubprojectFormat(item);
        if (subprojectFormat !== 'both')
            modifiers.push(subprojectFormat === 'off' ? 'no subproject' : 'subproject only');
        if (!isPartColorsEnabled(item))
            modifiers.push('no part colors');
        const maxWidthText = getMaxWidthModifier(item);
        if (maxWidthText)
            modifiers.push(maxWidthText);
        return {
            displayText: this.getDisplayName(),
            modifierText: makeModifierText(modifiers)
        };
    }

    getHideableStates(): HideableState[] {
        return [NO_GIT_HIDEABLE_STATE];
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        if (action === TOGGLE_LINK_ACTION) {
            return this.cycleIdeLinkMode(item);
        }
        if (action === TOGGLE_SUBPROJECT_ACTION) {
            return this.cycleSubproject(item);
        }
        return null;
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const hideNoGit = isHidden(item, NO_GIT_HIDEABLE_STATE.key);
        const ideLinkMode = this.getIdeLinkMode(item);
        const paint = this.makePainter(item, settings);

        if (context.isPreview) {
            // With a width limit, a sample long enough for the limit to show
            const text = paint(applyMaxWidth(item.maxWidth ? 'my-long-repository-name' : 'my-repo', item.maxWidth), ROOT_DIR_PARTS.root);
            return ideLinkMode ? renderOsc8Link(buildIdeFileUrl('/Users/example/my-repo', ideLinkMode), text) : text;
        }

        let rootDir: string | null;
        let dotbare = false;
        if (isInsideGitWorkTree(context)) {
            rootDir = this.getGitRootDir(context);
        } else {
            rootDir = findDotbareRootCached(resolveGitCwd(context), { ttlMs: getGitCacheTtlMs(context) });
            dotbare = rootDir !== null;
        }
        if (!rootDir) {
            return hideNoGit ? null : '(no git)';
        }

        const text = this.getDisplayText(rootDir, item, context, dotbare, paint);
        return ideLinkMode ? renderOsc8Link(buildIdeFileUrl(rootDir, ideLinkMode), text) : text;
    }

    private makePainter(item: WidgetItem, settings: Settings): PartPainter {
        // A global foreground override wins over every part
        if (settings.overrideForegroundColor) {
            return plain;
        }
        return makePartPainter(withLegacyDotbareColor(item), {
            colorLevel: getColorLevelString(settings.colorLevel),
            colorsDisabled: settings.colorLevel === 0
        });
    }

    // "root (sub)", "sub" alone, or the root, each name in its part's color
    private formatName(item: WidgetItem, rootName: string, subproject: string | null, dotbare: boolean, paint: PartPainter): string {
        const format = getSubprojectFormat(item);
        const root = paint(rootName, dotbare ? ROOT_DIR_PARTS.dotbare : ROOT_DIR_PARTS.root);
        if (subproject === null || format === 'off') {
            return root;
        }
        const sub = paint(subproject, ROOT_DIR_PARTS.subproject);
        return format === 'only' ? sub : `${root} (${sub})`;
    }

    // The root's name, then the nearest directory below it with its own
    // CLAUDE.md; a maximum width cuts the whole text, before it is colored
    private getDisplayText(rootDir: string, item: WidgetItem, context: RenderContext, dotbare: boolean, paint: PartPainter): string {
        const rootName = this.getRootDirName(rootDir);
        const cwd = resolveGitCwd(context);
        const subprojectDir = cwd && getSubprojectFormat(item) !== 'off'
            ? findSubprojectDir(cwd, rootDir)
            : null;
        const subproject = subprojectDir ? this.getRootDirName(subprojectDir) : null;
        const plainText = this.formatName(item, rootName, subproject, dotbare, plain);
        const cut = applyMaxWidth(plainText, item.maxWidth);
        if (cut !== plainText) {
            // A cut text keeps one color: the subfolder's when it shows alone
            const part = getSubprojectFormat(item) === 'only' && subproject !== null
                ? ROOT_DIR_PARTS.subproject
                : (dotbare ? ROOT_DIR_PARTS.dotbare : ROOT_DIR_PARTS.root);
            return paint(cut, part);
        }
        return this.formatName(item, rootName, subproject, dotbare, paint);
    }

    private cycleSubproject(item: WidgetItem): WidgetItem {
        const current = getSubprojectFormat(item);
        const next = SUBPROJECT_FORMATS[(SUBPROJECT_FORMATS.indexOf(current) + 1) % SUBPROJECT_FORMATS.length] ?? 'both';
        const cleaned = removeMetadataKeys(item, [SUBPROJECT_KEY, HIDE_SUBPROJECT_KEY]);
        return next === 'both' ? cleaned : { ...cleaned, metadata: { ...cleaned.metadata, [SUBPROJECT_KEY]: next } };
    }

    private getGitRootDir(context: RenderContext): string | null {
        return runGit('rev-parse --show-toplevel', context);
    }

    private getRootDirName(rootDir: string): string {
        // Splitting drops the empty parts that trailing separators leave. Only a
        // path of separators alone, such as "/", has no part left and shows as is
        const parts = rootDir.split(/[\\/]/).filter(Boolean);
        const lastPart = parts[parts.length - 1];
        return lastPart && lastPart.length > 0 ? lastPart : rootDir;
    }

    getCustomKeybinds(): CustomKeybind[] {
        return [
            { key: 'l', label: '(l)ink to IDE', action: TOGGLE_LINK_ACTION },
            { key: 's', label: '(s)ubproject', action: TOGGLE_SUBPROJECT_ACTION },
            getMaxWidthKeybind(),
            { key: 'p', label: '(p)art colors', action: EDIT_PART_COLORS_ACTION }
        ];
    }

    renderEditor(props: WidgetEditorProps) {
        if (props.action === MAX_WIDTH_ACTION) {
            return renderMaxWidthEditor(props);
        }
        if (props.action === EDIT_PART_COLORS_ACTION) {
            return renderPartColorsEditor(props, {
                title: 'Git Root Dir',
                parts: PART_LIST,
                // A repo with a subfolder, and a dotbare directory, in the
                // subfolder format chosen (both names when it is off)
                sample: (draft) => {
                    const settings = props.settings;
                    if (!settings) {
                        return '';
                    }
                    const paint = this.makePainter(draft, settings);
                    const sampleItem = getSubprojectFormat(draft) === 'off' ? removeMetadataKeys(draft, [SUBPROJECT_KEY, HIDE_SUBPROJECT_KEY]) : draft;
                    const color = (text: string) => applyColors(text, draft.color ?? this.getDefaultColor(), undefined, false, getColorLevelString(settings.colorLevel), undefined, true);
                    return `${color(this.formatName(sampleItem, 'my-repo', 'my-tool', false, paint))}   ${color(this.formatName(sampleItem, 'i3', null, true, paint))}`;
                }
            });
        }
        return null;
    }

    // The part colors color themselves; the rest takes the widget's color
    colorsOnlyItsRuns(item: WidgetItem): boolean {
        return isPartColorsEnabled(item);
    }

    handlesMaxWidth(): boolean { return true; }
    supportsRawValue(): boolean { return false; }
    supportsColors(item: WidgetItem): boolean { return true; }

    private getIdeLinkMode(item: WidgetItem): IdeLinkMode | null {
        const configuredMode = item.metadata?.[IDE_LINK_KEY];
        if (configuredMode && IDE_LINK_MODES.includes(configuredMode as IdeLinkMode)) {
            return configuredMode as IdeLinkMode;
        }

        if (isMetadataFlagEnabled(item, LEGACY_CURSOR_LINK_KEY)) {
            return 'cursor';
        }

        return null;
    }

    private cycleIdeLinkMode(item: WidgetItem): WidgetItem {
        const currentMode = this.getIdeLinkMode(item);
        const currentIndex = currentMode ? IDE_LINK_MODES.indexOf(currentMode) : -1;
        const nextMode = currentIndex === IDE_LINK_MODES.length - 1 ? null : (IDE_LINK_MODES[currentIndex + 1] ?? null);
        const {
            [IDE_LINK_KEY]: removedIdeLink,
            [LEGACY_CURSOR_LINK_KEY]: removedLegacyLink,
            ...restMetadata
        } = item.metadata ?? {};

        return {
            ...item,
            metadata: nextMode ? {
                ...restMetadata,
                [IDE_LINK_KEY]: nextMode
            } : (Object.keys(restMetadata).length > 0 ? restMetadata : undefined)
        };
    }
}
