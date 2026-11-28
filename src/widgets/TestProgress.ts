import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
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

import { isHidden } from './shared/hideable';
import { formatRawOrLabeledValue } from './shared/raw-or-labeled';

const LABEL = 'Tests: ';

const NO_RUN_HIDEABLE_STATE: HideableState = { key: 'no-run', label: 'when this project has no test run' };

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
    exitStatus: null
};

// test-progress names runs by the git top level, or the directory itself
// outside git
function getProjectRoot(context: RenderContext): string | null {
    return runGit('rev-parse --show-toplevel', context) ?? resolveGitCwd(context) ?? null;
}

export function formatTestRun(run: TestRunSummary): string {
    switch (run.state) {
        case 'running': {
            if (!run.counted) {
                return 'running';
            }
            const total = run.total === null ? '' : `/${run.totalEstimated ? '~' : ''}${run.total}`;
            const failed = run.failed > 0 ? ` ✗${run.failed}` : '';
            return `${run.done}${total}${failed}`;
        }
        case 'passed':
            return run.counted ? `✓${run.passed}` : '✓';
        case 'failed':
            return run.counted ? `✗${run.failed}` : `✗ exit ${run.exitStatus ?? '?'}`;
        case 'aborted':
            return 'aborted';
    }
}

function formatStatus(mode: TestProgressMode | null, run: TestRunSummary | null): string {
    return [mode, run ? formatTestRun(run) : null]
        .filter((part): part is string => part !== null)
        .join(' · ');
}

export class TestProgressWidget implements Widget {
    getDefaultColor(): string { return 'cyan'; }
    getDescription(): string { return 'Shows the test-progress pane mode and this project\'s latest test run'; }
    getDetails(): string { return 'The pane mode (off, compact, verbose or default) a test-progress run started here would use, set with /ccstatusline:tests or ccstatusline --test-view, then the project\'s newest run: done/total and failures while it runs, ✓ passed or ✗ failed counts after. Shows nothing outside tmux until a run exists.'; }
    getDisplayName(): string { return 'Test Progress'; }
    getCategory(): string { return 'Environment'; }
    getLabelPrefix(): string { return LABEL; }
    getEditorDisplay(_item: WidgetItem): WidgetEditorDisplay {
        return { displayText: this.getDisplayName() };
    }

    getHideableStates(): HideableState[] {
        return [NO_RUN_HIDEABLE_STATE];
    }

    render(item: WidgetItem, context: RenderContext, _settings: Settings): string | null {
        if (context.isPreview) {
            return formatRawOrLabeledValue(item, LABEL, formatStatus(PREVIEW_MODE, PREVIEW_RUN));
        }

        const root = getProjectRoot(context);
        const run = root ? readLatestTestRun(root) : null;
        if (!run && isHidden(item, NO_RUN_HIDEABLE_STATE.key)) {
            return null;
        }

        const mode = resolveTestProgressMode();
        if (mode === null && !run) {
            return null;
        }

        return formatRawOrLabeledValue(item, LABEL, formatStatus(mode, run));
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(_item: WidgetItem): boolean { return true; }
}
