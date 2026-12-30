import * as fs from 'node:fs';
import * as path from 'node:path';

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
import {
    getDotbareBranch,
    isInDotbareDir
} from '../utils/dotbare-git';
import {
    getGitShortSha,
    isInsideGitWorkTree,
    runGit
} from '../utils/git';
import {
    buildBranchWebUrl,
    getRemoteInfo
} from '../utils/git-remote';
import {
    encodeGitRefForUrlPath,
    renderOsc8Link
} from '../utils/hyperlink';
import { isInsideJjRepo } from '../utils/jj';

import {
    DOTBARE_PART,
    paintDotbare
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
import { isMetadataFlagEnabled } from './shared/metadata';
import { renderPartColorsEditor } from './shared/part-colors-editor';
import {
    formatSymbolPrefix,
    getSymbolKeybind,
    renderSymbolOverrideEditor
} from './shared/symbol-override';
import { getGraphemes } from './shared/text-cursor';

const DEFAULT_SYMBOL = '⎇';
const LINK_KEY = 'linkToRepo';
const LEGACY_LINK_KEY = 'linkToGitHub';
const TOGGLE_LINK_ACTION = 'toggle-link';
const BRANCH_REF_PREFIX = 'refs/heads/';
const EDIT_PART_COLORS_ACTION = 'edit-part-colors';

function isLinkEnabled(item: WidgetItem): boolean {
    return isMetadataFlagEnabled(item, LINK_KEY)
        || (item.metadata?.[LINK_KEY] === undefined && isMetadataFlagEnabled(item, LEGACY_LINK_KEY));
}

function toggleLink(item: WidgetItem): WidgetItem {
    const nextEnabled = !isLinkEnabled(item);
    const {
        [LINK_KEY]: removedLink,
        [LEGACY_LINK_KEY]: removedLegacyLink,
        ...restMetadata
    } = item.metadata ?? {};

    const nextMetadata = nextEnabled
        ? { ...restMetadata, [LINK_KEY]: 'true' }
        : restMetadata;

    return {
        ...item,
        metadata: Object.keys(nextMetadata).length > 0 ? nextMetadata : undefined
    };
}

export class GitBranchWidget implements Widget {
    getDefaultColor(): string { return 'magenta'; }
    getDescription(): string { return 'Shows the current git branch name, or the dotbare repository\'s in a directory dotbare tracks'; }
    getDetails(): string { return 'The branch checked out in the session\'s directory, after a ⎇ glyph. A detached HEAD (a rebase, bisect or tag checkout) shows its short commit in parentheses, and outside a repository it shows ⎇ (no git); in a directory dotbare tracks it shows the dotbare repository\'s branch in a color of its own. Options: a link to the branch on the origin\'s web page, fish-style abbreviation (feature/team/topic becomes f/t/topic) and a maximum width.'; }
    getDisplayName(): string { return 'Git Branch'; }
    getCategory(): string { return 'Git'; }
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        const isLink = isLinkEnabled(item);
        const modifiers: string[] = [];
        if (isLink)
            modifiers.push('repo link');
        if (item.metadata?.fishStyle === 'true')
            modifiers.push('fish-style');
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
            return toggleLink(item);
        }
        if (action === 'toggle-fish-style') {
            const enabled = item.metadata?.fishStyle === 'true';
            const { fishStyle, ...restMetadata } = item.metadata ?? {};
            const nextMetadata = enabled ? restMetadata : { ...restMetadata, fishStyle: 'true' };
            return {
                ...item,
                metadata: Object.keys(nextMetadata).length > 0 ? nextMetadata : undefined
            };
        }
        return null;
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const hideNoGit = isHidden(item, NO_GIT_HIDEABLE_STATE.key);
        const isLink = isLinkEnabled(item);
        const fishStyle = item.metadata?.fishStyle === 'true';
        const prefix = formatSymbolPrefix(item, DEFAULT_SYMBOL);

        if (context.isPreview) {
            return this.renderPreview(item, prefix, isLink, fishStyle);
        }

        if (!isInsideGitWorkTree(context)) {
            const dotbareBranch = isInDotbareDir(context) ? getDotbareBranch(context) : null;
            if (dotbareBranch) {
                const shown = dotbareBranch.startsWith('(') ? dotbareBranch : this.abbreviateBranch(dotbareBranch, fishStyle);
                return paintDotbare(applyMaxWidth(item.rawValue ? shown : `${prefix}${shown}`, item.maxWidth), item, settings);
            }
            return hideNoGit ? null : `${prefix}(no git)`;
        }

        // A detached HEAD (rebase, bisect, tag checkout) has no branch, so
        // show its commit in parentheses, as git prompts do. jj keeps git's
        // HEAD detached in a colocated repo, on a commit the user never
        // checked out, so there it's no branch at all.
        const branch = this.getGitBranch(context);
        const ref = branch ?? (this.isColocatedJjRepo(context) ? null : getGitShortSha(context));
        if (!ref) {
            return hideNoGit ? null : `${prefix}(no git)`;
        }

        // A detached HEAD renders as "(sha)" and must not be fish-abbreviated
        const value = branch ?? `(${ref})`;
        const displayValue = branch === null ? value : this.abbreviateBranch(value, fishStyle);
        const displayText = applyMaxWidth(item.rawValue ? displayValue : `${prefix}${displayValue}`, item.maxWidth);

        if (isLink) {
            const origin = getRemoteInfo('origin', context);
            if (origin) {
                return renderOsc8Link(
                    buildBranchWebUrl(origin, encodeGitRefForUrlPath(ref)),
                    displayText
                );
            }
        }

        return displayText;
    }

    private renderPreview(item: WidgetItem, prefix: string, isLink: boolean, fishStyle: boolean): string {
        // With a width limit, a sample long enough for the limit to show
        const sample = item.maxWidth ? 'feature/long-branch-name' : 'main';
        const display = this.abbreviateBranch(sample, fishStyle);
        const text = applyMaxWidth(item.rawValue ? display : `${prefix}${display}`, item.maxWidth);
        return isLink ? renderOsc8Link(`https://github.com/owner/repo/tree/${sample}`, text) : text;
    }

    private getGitBranch(context: RenderContext): string | null {
        // The full ref, since --short turns it into "heads/<name>" when a tag
        // has the same name
        const ref = runGit('symbolic-ref HEAD', context);
        return ref?.startsWith(BRANCH_REF_PREFIX) ? ref.slice(BRANCH_REF_PREFIX.length) : ref;
    }

    // Fish-style branch abbreviation: every segment but the last collapses to
    // its first character, so 'main' -> 'm' and 'fix/np/story' -> 'f/p/story'.
    private abbreviateBranch(branch: string, fishStyle: boolean): string {
        if (!fishStyle) {
            return branch;
        }
        const parts = branch.split('/');
        if (parts.length === 1) {
            return getGraphemes(branch)[0] ?? '';
        }
        return parts.map((part, index) => (index === parts.length - 1 ? part : getGraphemes(part)[0] ?? '')).join('/');
    }

    // jj finds its workspace from the nearest .jj above, past a git repo's own
    // root, so `jj root` also succeeds in a plain git repo anywhere under a jj
    // workspace. The repo is colocated only when its work tree holds the .jj.
    private isColocatedJjRepo(context: RenderContext): boolean {
        if (!isInsideJjRepo(context)) {
            return false;
        }

        const topLevel = runGit('rev-parse --show-toplevel', context);
        if (!topLevel) {
            return false;
        }

        try {
            return fs.statSync(path.join(topLevel, '.jj')).isDirectory();
        } catch {
            return false;
        }
    }

    getCustomKeybinds(): CustomKeybind[] {
        return [
            { key: 'l', label: '(l)ink to repo', action: TOGGLE_LINK_ACTION },
            { key: 'f', label: '(f)ish style', action: 'toggle-fish-style' },
            getMaxWidthKeybind(),
            getSymbolKeybind(),
            { key: 'p', label: '(p)art colors', action: EDIT_PART_COLORS_ACTION }
        ];
    }

    renderEditor(props: WidgetEditorProps) {
        if (props.action === MAX_WIDTH_ACTION) {
            return renderMaxWidthEditor(props);
        }
        if (props.action === EDIT_PART_COLORS_ACTION) {
            return renderPartColorsEditor(props, {
                title: 'Git Branch',
                parts: [DOTBARE_PART],
                // The branch as a directory dotbare tracks shows it
                sample: (draft) => {
                    const settings = props.settings;
                    if (!settings) {
                        return '';
                    }
                    const text = paintDotbare(`${formatSymbolPrefix(draft, DEFAULT_SYMBOL)}master`, draft, settings);
                    return applyColors(text, draft.color ?? this.getDefaultColor(), undefined, false, getColorLevelString(settings.colorLevel), undefined, true);
                }
            });
        }
        return renderSymbolOverrideEditor(props, DEFAULT_SYMBOL);
    }

    handlesMaxWidth(): boolean { return true; }
    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
}
