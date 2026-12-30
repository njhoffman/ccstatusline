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
    isInsideGitWorkTree,
    resolveGitCwd
} from '../utils/git';
import type { GitCiChecks } from '../utils/git-review-cache';
import { getCachedGitCiChecks } from '../utils/git-review-cache';

import { makeModifierText } from './shared/editor-display';
import {
    NO_GIT_HIDEABLE_STATE,
    isHidden
} from './shared/hideable';
import { removeMetadataKeys } from './shared/metadata';
import {
    isPartColorsEnabled,
    makePartPainter,
    type ColorPart,
    type PartPainter
} from './shared/part-colors';
import { renderPartColorsEditor } from './shared/part-colors-editor';

const NO_CHECKS = '-';
const NO_DATA_HIDEABLE_STATE: HideableState = { key: 'no-data', label: 'when there is no check data' };
// Metadata: 'names' lists the jobs by name instead of counting them
const JOBS_KEY = 'jobs';
const TOGGLE_JOBS_ACTION = 'toggle-jobs';
const EDIT_PART_COLORS_ACTION = 'edit-part-colors';
const DEFAULT_COLOR = 'green';
const SYMBOLS = {
    passing: '✓',
    failing: '✗',
    pending: '●'
} as const;
type CiState = keyof typeof SYMBOLS;

// Each state's mark and count (or job name) draws in its own color; the
// spaces between them take the widget's
export const CI_PARTS = {
    failing: { key: 'failing', label: 'failing ✗', defaultColor: 'red' },
    pending: { key: 'pending', label: 'pending ●', defaultColor: 'yellow' },
    passing: { key: 'passing', label: 'passing ✓', defaultColor: 'green' }
} satisfies Record<CiState, ColorPart>;
const PART_LIST: ColorPart[] = Object.values(CI_PARTS);

const plain: PartPainter = text => text;

export interface GitCiStatusWidgetDeps {
    getCachedGitCiChecks: typeof getCachedGitCiChecks;
    getProcessCwd: typeof process.cwd;
    isInsideGitWorkTree: typeof isInsideGitWorkTree;
    resolveGitCwd: typeof resolveGitCwd;
}

const DEFAULT_DEPS: GitCiStatusWidgetDeps = {
    getCachedGitCiChecks,
    getProcessCwd: () => process.cwd(),
    isInsideGitWorkTree,
    resolveGitCwd
};

const PREVIEW_CHECKS: GitCiChecks = {
    state: 'failing',
    failing: 1,
    pending: 1,
    success: 5,
    jobs: [
        { name: 'Build', state: 'failing' },
        { name: 'Test', state: 'pending' },
        { name: 'Lint', state: 'passing' }
    ]
};

function showsJobNames(item: WidgetItem): boolean {
    return item.metadata?.[JOBS_KEY] === 'names';
}

function mark(state: CiState, text: string | number, paint: PartPainter): string {
    return paint(`${SYMBOLS[state]}${text}`, CI_PARTS[state]);
}

export function buildDisplay(checks: GitCiChecks, rawValue: boolean, jobNames: boolean, paint: PartPainter = plain): string {
    if (rawValue)
        return checks.state;

    // Without names (only skipped jobs, or a cache that has none) the counts stand in
    if (jobNames && checks.jobs && checks.jobs.length > 0)
        return checks.jobs.map(job => mark(job.state, job.name, paint)).join(' ');

    const parts: string[] = [];
    if (checks.failing > 0)
        parts.push(mark('failing', checks.failing, paint));
    if (checks.pending > 0)
        parts.push(mark('pending', checks.pending, paint));
    if (checks.success > 0)
        parts.push(mark('passing', checks.success, paint));

    return parts.length > 0 ? parts.join(' ') : mark(checks.state, 0, paint);
}

function getPainter(item: WidgetItem, settings: Settings | undefined): PartPainter {
    if (!settings)
        return plain;
    return makePartPainter(item, {
        colorLevel: getColorLevelString(settings.colorLevel),
        colorsDisabled: settings.colorLevel === 0
    });
}

export class GitCiStatusWidget implements Widget {
    constructor(private readonly deps: GitCiStatusWidgetDeps = DEFAULT_DEPS) {}

    getDefaultColor(): string {
        return DEFAULT_COLOR;
    }

    getDescription(): string {
        return 'Shows the CI jobs of the branch\'s open PR, or of its last pushed commit (GitHub only)';
    }

    getDetails(): string {
        return 'The CI jobs of the branch\'s open pull request, or without one of its newest commit pushed to origin, counted as failing (✗), pending (●) and passing (✓), e.g. ✗1 ●1 ✓5; - when GitHub has none. n lists the jobs by name instead, failing first, and p sets each state\'s color. GitHub only, through gh, with the lookup cached like Git PR\'s. Raw value shows failing, pending or passing.';
    }

    getDisplayName(): string {
        return 'Git CI Status';
    }

    getCategory(): string {
        return 'Git';
    }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        const modifiers: string[] = [];
        if (showsJobNames(item))
            modifiers.push('job names');
        if (!isPartColorsEnabled(item))
            modifiers.push('no part colors');
        return {
            displayText: this.getDisplayName(),
            modifierText: makeModifierText(modifiers)
        };
    }

    getCustomKeybinds(): CustomKeybind[] {
        return [
            { key: 'n', label: 'job (n)ames', action: TOGGLE_JOBS_ACTION },
            { key: 'p', label: '(p)art colors', action: EDIT_PART_COLORS_ACTION }
        ];
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        if (action !== TOGGLE_JOBS_ACTION) {
            return null;
        }
        return showsJobNames(item)
            ? removeMetadataKeys(item, [JOBS_KEY])
            : { ...item, metadata: { ...item.metadata, [JOBS_KEY]: 'names' } };
    }

    getHideableStates(): HideableState[] {
        return [NO_GIT_HIDEABLE_STATE, NO_DATA_HIDEABLE_STATE];
    }

    render(
        item: WidgetItem,
        context: RenderContext,
        settings: Settings
    ): string | null {
        const rawValue = item.rawValue ?? false;
        const paint = getPainter(item, settings);

        if (context.isPreview) {
            return buildDisplay(PREVIEW_CHECKS, rawValue, showsJobNames(item), paint);
        }

        if (!this.deps.isInsideGitWorkTree(context)) {
            return isHidden(item, NO_GIT_HIDEABLE_STATE.key) ? null : '(no git)';
        }

        const cwd = this.deps.resolveGitCwd(context) ?? this.deps.getProcessCwd();
        const checks = this.deps.getCachedGitCiChecks(cwd, { context });
        if (!checks) {
            return isHidden(item, NO_DATA_HIDEABLE_STATE.key) ? null : NO_CHECKS;
        }

        return buildDisplay(checks, rawValue, showsJobNames(item), paint);
    }

    renderEditor(props: WidgetEditorProps) {
        return renderPartColorsEditor(props, {
            title: 'Git CI Status',
            parts: PART_LIST,
            sample: (draft) => {
                const settings = props.settings;
                if (!settings)
                    return '';
                const text = buildDisplay(PREVIEW_CHECKS, false, showsJobNames(draft), getPainter(draft, settings));
                return applyColors(text, draft.color ?? DEFAULT_COLOR, undefined, false, getColorLevelString(settings.colorLevel), undefined, true);
            }
        });
    }

    // Each state's mark colors itself; the rest takes the widget's color
    colorsOnlyItsRuns(item: WidgetItem): boolean {
        return isPartColorsEnabled(item);
    }

    supportsRawValue(): boolean {
        return true;
    }

    supportsColors(_item: WidgetItem): boolean {
        return true;
    }
}
