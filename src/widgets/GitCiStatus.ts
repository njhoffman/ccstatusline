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

const NO_CHECKS = '-';
const NO_DATA_HIDEABLE_STATE: HideableState = { key: 'no-data', label: 'when there is no check data' };
// Metadata: 'names' lists the jobs by name instead of counting them
const JOBS_KEY = 'jobs';
const TOGGLE_JOBS_ACTION = 'toggle-jobs';
const SYMBOLS = {
    success: '✓',
    passing: '✓',
    failing: '✗',
    pending: '●'
} as const;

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

function buildDisplay(checks: GitCiChecks, rawValue: boolean, jobNames: boolean): string {
    if (rawValue)
        return checks.state;

    // Without names (only skipped jobs, or a cache that has none) the counts stand in
    if (jobNames && checks.jobs && checks.jobs.length > 0)
        return checks.jobs.map(job => `${SYMBOLS[job.state]}${job.name}`).join(' ');

    const parts: string[] = [];
    if (checks.failing > 0)
        parts.push(`${SYMBOLS.failing}${checks.failing}`);
    if (checks.pending > 0)
        parts.push(`${SYMBOLS.pending}${checks.pending}`);
    if (checks.success > 0)
        parts.push(`${SYMBOLS.success}${checks.success}`);

    return parts.length > 0 ? parts.join(' ') : `${SYMBOLS[checks.state]}0`;
}

export class GitCiStatusWidget implements Widget {
    constructor(private readonly deps: GitCiStatusWidgetDeps = DEFAULT_DEPS) {}

    getDefaultColor(): string {
        return 'green';
    }

    getDescription(): string {
        return 'Shows the CI jobs of the branch\'s open PR, or of its last pushed commit (GitHub only)';
    }

    getDisplayName(): string {
        return 'Git CI Status';
    }

    getCategory(): string {
        return 'Git';
    }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return {
            displayText: this.getDisplayName(),
            modifierText: makeModifierText(showsJobNames(item) ? ['job names'] : [])
        };
    }

    getCustomKeybinds(): CustomKeybind[] {
        return [{ key: 'n', label: 'job (n)ames', action: TOGGLE_JOBS_ACTION }];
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
        _settings: Settings
    ): string | null {
        const rawValue = item.rawValue ?? false;

        if (context.isPreview) {
            return buildDisplay(PREVIEW_CHECKS, rawValue, showsJobNames(item));
        }

        if (!this.deps.isInsideGitWorkTree(context)) {
            return isHidden(item, NO_GIT_HIDEABLE_STATE.key) ? null : '(no git)';
        }

        const cwd = this.deps.resolveGitCwd(context) ?? this.deps.getProcessCwd();
        const checks = this.deps.getCachedGitCiChecks(cwd, { context });
        if (!checks) {
            return isHidden(item, NO_DATA_HIDEABLE_STATE.key) ? null : NO_CHECKS;
        }

        return buildDisplay(checks, rawValue, showsJobNames(item));
    }

    supportsRawValue(): boolean {
        return true;
    }

    supportsColors(_item: WidgetItem): boolean {
        return true;
    }
}
