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
    runGit
} from '../utils/git';
import {
    readLatestTestRun,
    resolveTestProgressMode,
    type TestProgressMode,
    type TestRunSummary
} from '../utils/test-progress';

import { makeModifierText } from './shared/editor-display';
import { isHidden } from './shared/hideable';
import {
    isMetadataFlagEnabled,
    toggleMetadataFlag
} from './shared/metadata';
import { formatRawOrLabeledValue } from './shared/raw-or-labeled';
import {
    renderStyledBar,
    type BarEnvironment
} from './shared/styled-bar';

const LABEL = 'Tests: ';

const NO_RUN_HIDEABLE_STATE: HideableState = { key: 'no-run', label: 'when this project has no test run' };
const STALE_RUN_MS = 30 * 60 * 1000;
const STALE_RUN_HIDEABLE_STATE: HideableState = { key: 'stale-run', label: 'when the latest run ended over 30 minutes ago' };

const BAR_KEY = 'bar';
const TOGGLE_BAR_ACTION = 'toggle-bar';
const BAR_WIDTH = 10;

const PREVIEW_MODE: TestProgressMode = 'compact';
const PREVIEW_RUN: TestRunSummary = {
    state: 'running',
    done: 2358,
    passed: 2356,
    failed: 1,
    skipped: 1,
    total: 4716,
    totalEstimated: false,
    counted: true,
    exitStatus: null,
    endedAt: null
};

// test-progress names runs by the git top level, or the directory itself
// outside git
function getProjectRoot(context: RenderContext): string | null {
    return runGit('rev-parse --show-toplevel', context) ?? resolveGitCwd(context) ?? null;
}

// Draws the bar for a share of the tests; given only while the bar is on
export type TestBarDrawer = (percent: number) => string;

export function formatTestRun(run: TestRunSummary, drawBar?: TestBarDrawer): string {
    switch (run.state) {
        case 'running': {
            if (!run.counted) {
                return 'running';
            }
            const total = run.total === null ? '' : `/${run.totalEstimated ? '~' : ''}${run.total}`;
            const failed = run.failed > 0 ? ` ✗${run.failed}` : '';
            // A bar needs a total to measure against
            const bar = drawBar && run.total !== null && run.total > 0
                ? `[${drawBar(Math.min(100, (run.done / run.total) * 100))}] `
                : '';
            return `${bar}${run.done}${total}${failed}`;
        }
        case 'passed':
            return run.counted ? `✓${run.passed}` : '✓';
        case 'failed':
            return run.counted ? `✗${run.failed}` : `✗ exit ${run.exitStatus ?? '?'}`;
        case 'aborted':
            return 'aborted';
    }
}

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** How long ago a run ended, in its largest whole unit: 12m ago, 3h ago. */
export function formatRunAge(endedAt: number, now: number): string {
    const age = Math.max(0, now - endedAt);
    if (age < MINUTE_MS) {
        return 'just now';
    }
    if (age < HOUR_MS) {
        return `${Math.floor(age / MINUTE_MS)}m ago`;
    }
    if (age < DAY_MS) {
        return `${Math.floor(age / HOUR_MS)}h ago`;
    }
    return `${Math.floor(age / DAY_MS)}d ago`;
}

// The mode is named only when something set it: the default pane is what a
// run does anyway
function shownMode(mode: TestProgressMode | null): TestProgressMode | null {
    return mode === 'default' ? null : mode;
}

function formatStatus(mode: TestProgressMode | null, run: TestRunSummary | null, now: number, drawBar?: TestBarDrawer): string {
    const endedAt = run?.endedAt;
    const age = typeof endedAt === 'number' ? formatRunAge(endedAt, now) : null;
    return [shownMode(mode), run ? formatTestRun(run, drawBar) : null, age]
        .filter((part): part is string => part !== null)
        .join(' · ');
}

export class TestProgressWidget implements Widget {
    getDefaultColor(): string { return 'cyan'; }
    getDescription(): string { return 'Shows the test-progress pane mode and this project\'s latest test run'; }
    getDetails(): string { return 'The pane mode (off, bottom, compact or verbose; nothing for the default side pane) a test-progress run started here would use, set with /ccstatusline:tests or ccstatusline --test-view, then the project\'s newest run: done/total and failures while it runs, ✓ passed or ✗ failed counts after, with how long ago the run ended. Shows nothing outside tmux until a run exists.'; }
    getDisplayName(): string { return 'Test Progress'; }
    getCategory(): string { return 'Environment'; }
    getLabelPrefix(): string { return LABEL; }
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return {
            displayText: this.getDisplayName(),
            modifierText: makeModifierText(isMetadataFlagEnabled(item, BAR_KEY) ? ['bar'] : [])
        };
    }

    getCustomKeybinds(): CustomKeybind[] {
        return [{ key: 'b', label: '(b)ar while running', action: TOGGLE_BAR_ACTION }];
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        return action === TOGGLE_BAR_ACTION ? toggleMetadataFlag(item, BAR_KEY) : null;
    }

    getHideableStates(): HideableState[] {
        return [NO_RUN_HIDEABLE_STATE, STALE_RUN_HIDEABLE_STATE];
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const env: BarEnvironment = { item, settings, context };
        // The bar shimmers, when animated, for as long as the run goes
        const drawBar: TestBarDrawer | undefined = isMetadataFlagEnabled(item, BAR_KEY)
            ? percent => renderStyledBar(percent, env, { width: BAR_WIDTH, modeStyle: 'block', active: true })
            : undefined;

        if (context.isPreview) {
            return formatRawOrLabeledValue(item, LABEL, formatStatus(PREVIEW_MODE, PREVIEW_RUN, 0, drawBar));
        }

        const now = Date.now();
        const root = getProjectRoot(context);
        const run = root ? readLatestTestRun(root) : null;
        if (!run && isHidden(item, NO_RUN_HIDEABLE_STATE.key)) {
            return null;
        }
        const endedAt = run?.endedAt;
        if (typeof endedAt === 'number' && now - endedAt > STALE_RUN_MS && isHidden(item, STALE_RUN_HIDEABLE_STATE.key)) {
            return null;
        }

        const mode = resolveTestProgressMode();
        if (shownMode(mode) === null && !run) {
            return null;
        }

        return formatRawOrLabeledValue(item, LABEL, formatStatus(mode, run, now, drawBar));
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(_item: WidgetItem): boolean { return true; }
    hasProgressBar(): boolean { return true; }
    // The bar colors its gradient and shimmer cells itself
    colorsOnlyItsRuns(item: WidgetItem): boolean { return isMetadataFlagEnabled(item, BAR_KEY); }
}
