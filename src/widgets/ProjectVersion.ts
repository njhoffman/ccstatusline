import * as os from 'node:os';

import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    CustomKeybind,
    HideableState,
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';
import {
    resolveGitCwd,
    runGitArgs
} from '../utils/git';
import {
    findManifestVersion,
    resolveProjectVersion,
    type ProjectVersion,
    type ProjectVersionRequest,
    type VersionSourceMode
} from '../utils/project-version';

import {
    CYCLE_FORMAT_ACTION,
    getFormat,
    handleFormatAction,
    type FormatOptions
} from './shared/format-options';
import { isHidden } from './shared/hideable';
import {
    isMetadataFlagEnabled,
    toggleMetadataFlag
} from './shared/metadata';

const FORMATS = ['version', 'version-source'] as const;
type VersionFormat = typeof FORMATS[number];
const SOURCE_MODES: readonly VersionSourceMode[] = ['auto', 'manifest', 'tag'];

const SOURCE_KEY = 'source';
const DISTANCE_KEY = 'distance';
const UNRELEASED_KEY = 'unreleased';

const CYCLE_SOURCE_ACTION = 'cycle-source';
const TOGGLE_DISTANCE_ACTION = 'toggle-distance';
const TOGGLE_UNRELEASED_ACTION = 'toggle-unreleased';

const UNRELEASED_MARK = '*';
const NO_VERSION_TEXT = 'no version';

const NONE_HIDEABLE_STATE: HideableState = { key: 'none', label: 'when no version is found', defaultEnabled: true };

// No format draws an icon, so the Nerd Font toggle never applies
const FORMAT_OPTIONS: FormatOptions<VersionFormat> = {
    formats: FORMATS,
    defaultFormat: 'version',
    canUseNerdFont: () => false
};

function getSourceMode(item: WidgetItem): VersionSourceMode {
    const mode = item.metadata?.[SOURCE_KEY];
    return (SOURCE_MODES as readonly string[]).includes(mode ?? '') ? mode as VersionSourceMode : 'auto';
}

// Cycles a metadata value, leaving the key out at its default
function cycleValue(item: WidgetItem, key: string, values: readonly string[], current: string): WidgetItem {
    const next = values[(values.indexOf(current) + 1) % values.length] ?? values[0];
    const { [key]: _removed, ...rest } = item.metadata ?? {};
    const metadata = next === values[0] ? rest : { ...rest, [key]: next ?? '' };
    return { ...item, metadata: Object.keys(metadata).length > 0 ? metadata : undefined };
}

function getRequest(item: WidgetItem): ProjectVersionRequest {
    return {
        mode: getSourceMode(item),
        wantDistance: isMetadataFlagEnabled(item, DISTANCE_KEY),
        wantUnreleased: isMetadataFlagEnabled(item, UNRELEASED_KEY)
    };
}

function getPreviewVersion(request: ProjectVersionRequest): ProjectVersion {
    // Shows each enabled marker: a tagged release with commits on top, or,
    // with only the unreleased marker on, a bump not yet tagged
    if (request.wantUnreleased && !request.wantDistance) {
        return { version: '2.23.0', source: request.mode === 'tag' ? 'tag' : 'package.json', distance: null, unreleased: request.mode !== 'tag' };
    }
    return { version: '2.22.0', source: request.mode === 'tag' ? 'tag' : 'package.json', distance: 3, unreleased: false };
}

function formatVersion(item: WidgetItem, info: ProjectVersion, request: ProjectVersionRequest): string {
    let text = item.rawValue ? info.version : `v${info.version}`;
    if (request.wantDistance && info.distance !== null && info.distance > 0) {
        text += `+${info.distance}`;
    }
    if (request.wantUnreleased && info.unreleased) {
        text += UNRELEASED_MARK;
    }
    if (getFormat(item, FORMAT_OPTIONS) === 'version-source') {
        text += ` (${info.source})`;
    }
    return text;
}

export class ProjectVersionWidget implements Widget {
    getDefaultColor(): string { return 'cyan'; }
    getDescription(): string { return 'Shows the project\'s version from package.json, Cargo.toml, pyproject.toml, composer.json, deno.json, VERSION or version.txt, or its latest git tag'; }
    getDisplayName(): string { return 'Project Version'; }
    getCategory(): string { return 'Environment'; }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        const modifiers: string[] = [getFormat(item, FORMAT_OPTIONS), getSourceMode(item)];
        if (isMetadataFlagEnabled(item, DISTANCE_KEY)) {
            modifiers.push('+commits');
        }
        if (isMetadataFlagEnabled(item, UNRELEASED_KEY)) {
            modifiers.push('unreleased*');
        }
        return {
            displayText: this.getDisplayName(),
            modifierText: `(${modifiers.join(', ')})`
        };
    }

    getHideableStates(): HideableState[] {
        return [NONE_HIDEABLE_STATE];
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        switch (action) {
            case CYCLE_FORMAT_ACTION:
                return handleFormatAction(action, item, FORMAT_OPTIONS);
            case CYCLE_SOURCE_ACTION:
                return cycleValue(item, SOURCE_KEY, SOURCE_MODES, getSourceMode(item));
            case TOGGLE_DISTANCE_ACTION:
                return toggleMetadataFlag(item, DISTANCE_KEY);
            case TOGGLE_UNRELEASED_ACTION:
                return toggleMetadataFlag(item, UNRELEASED_KEY);
            default:
                return null;
        }
    }

    render(item: WidgetItem, context: RenderContext, _settings: Settings): string | null {
        const request = getRequest(item);
        const info = context.isPreview
            ? getPreviewVersion(request)
            : resolveProjectVersion(request, {
                git: args => runGitArgs(args, context),
                cwd: resolveGitCwd(context) ?? process.cwd(),
                home: os.homedir(),
                findManifest: findManifestVersion
            });

        if (info === null) {
            return isHidden(item, NONE_HIDEABLE_STATE.key, true) ? null : NO_VERSION_TEXT;
        }
        return formatVersion(item, info, request);
    }

    getCustomKeybinds(): CustomKeybind[] {
        return [
            { key: 'f', label: '(f)ormat', action: CYCLE_FORMAT_ACTION },
            { key: 's', label: '(s)ource', action: CYCLE_SOURCE_ACTION },
            { key: 't', label: '(t)ag distance', action: TOGGLE_DISTANCE_ACTION },
            { key: 'u', label: '(u)nreleased mark', action: TOGGLE_UNRELEASED_ACTION }
        ];
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(_item: WidgetItem): boolean { return true; }
}
