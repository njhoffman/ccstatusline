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
import { getColorAnsiCode } from '../utils/colors';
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
import { isMetadataFlagEnabled } from './shared/metadata';

const IDE_LINK_KEY = 'linkToIDE';
const LEGACY_CURSOR_LINK_KEY = 'linkToCursor';
const TOGGLE_LINK_ACTION = 'toggle-link';
const DOTBARE_COLOR_KEY = 'dotbareColor';
const DEFAULT_DOTBARE_COLOR = 'brightYellow';
const HIDE_SUBPROJECT_KEY = 'hideSubproject';
const TOGGLE_SUBPROJECT_ACTION = 'toggle-subproject';
const IDE_LINK_LABELS: Record<IdeLinkMode, string> = {
    vscode: 'link-vscode',
    cursor: 'link-cursor',
    zed: 'link-zed'
};

export class GitRootDirWidget implements Widget {
    getDefaultColor(): string { return 'cyan'; }
    getDescription(): string { return 'Shows the git repository root directory name, or the project name in a directory tracked by dotbare, with the subdirectory in parentheses when it has its own CLAUDE.md'; }
    getDisplayName(): string { return 'Git Root Dir'; }
    getCategory(): string { return 'Git'; }
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        const ideLinkMode = this.getIdeLinkMode(item);
        const modifiers: string[] = [];
        if (ideLinkMode)
            modifiers.push(IDE_LINK_LABELS[ideLinkMode]);
        if (isMetadataFlagEnabled(item, HIDE_SUBPROJECT_KEY))
            modifiers.push('no subproject');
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
            return this.toggleSubproject(item);
        }
        return null;
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const hideNoGit = isHidden(item, NO_GIT_HIDEABLE_STATE.key);
        const ideLinkMode = this.getIdeLinkMode(item);

        if (context.isPreview) {
            // With a width limit, a sample long enough for the limit to show
            const name = applyMaxWidth(item.maxWidth ? 'my-long-repository-name' : 'my-repo', item.maxWidth);
            return ideLinkMode ? renderOsc8Link(buildIdeFileUrl('/Users/example/my-repo', ideLinkMode), name) : name;
        }

        if (!isInsideGitWorkTree(context)) {
            const dotbareRoot = findDotbareRootCached(resolveGitCwd(context), { ttlMs: getGitCacheTtlMs(context) });
            if (dotbareRoot) {
                return this.renderDotbareRoot(dotbareRoot, this.getDisplayText(dotbareRoot, item, context), item, settings, ideLinkMode);
            }
            return hideNoGit ? null : 'no git';
        }

        const rootDir = this.getGitRootDir(context);
        if (!rootDir) {
            return hideNoGit ? null : 'no git';
        }

        const name = this.getDisplayText(rootDir, item, context);

        if (ideLinkMode) {
            return renderOsc8Link(buildIdeFileUrl(rootDir, ideLinkMode), name);
        }

        return name;
    }

    // Tinted here because the renderer's color is the item's for both cases, so
    // this one sits inside it. A global foreground override still wins.
    private renderDotbareRoot(rootDir: string, name: string, item: WidgetItem, settings: Settings, ideLinkMode: IdeLinkMode | null): string {
        const color = item.metadata?.[DOTBARE_COLOR_KEY] ?? DEFAULT_DOTBARE_COLOR;
        const code = settings.colorLevel === 0 || settings.overrideForegroundColor
            ? ''
            : getColorAnsiCode(color, getColorLevelString(settings.colorLevel), false);
        const text = code ? `${code}${name}\x1b[39m` : name;

        return ideLinkMode ? renderOsc8Link(buildIdeFileUrl(rootDir, ideLinkMode), text) : text;
    }

    // The root's name, then the nearest directory below it with its own
    // CLAUDE.md, as "root (sub)"; a maximum width cuts the whole text
    private getDisplayText(rootDir: string, item: WidgetItem, context: RenderContext): string {
        const rootName = this.getRootDirName(rootDir);
        const cwd = resolveGitCwd(context);
        const subproject = cwd && !isMetadataFlagEnabled(item, HIDE_SUBPROJECT_KEY)
            ? findSubprojectDir(cwd, rootDir)
            : null;
        const text = subproject ? `${rootName} (${this.getRootDirName(subproject)})` : rootName;
        return applyMaxWidth(text, item.maxWidth);
    }

    private toggleSubproject(item: WidgetItem): WidgetItem {
        const { [HIDE_SUBPROJECT_KEY]: removed, ...rest } = item.metadata ?? {};
        if (isMetadataFlagEnabled(item, HIDE_SUBPROJECT_KEY)) {
            return { ...item, metadata: Object.keys(rest).length > 0 ? rest : undefined };
        }
        return { ...item, metadata: { ...rest, [HIDE_SUBPROJECT_KEY]: 'true' } };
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
            getMaxWidthKeybind()
        ];
    }

    renderEditor(props: WidgetEditorProps) {
        if (props.action === MAX_WIDTH_ACTION) {
            return renderMaxWidthEditor(props);
        }
        return null;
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
