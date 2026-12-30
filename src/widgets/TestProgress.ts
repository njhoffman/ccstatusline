import { getColorLevelString } from '../types/ColorLevel';
import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    CustomKeybind,
    HideableState,
    ThresholdStop,
    Widget,
    WidgetEditorDisplay,
    WidgetEditorProps,
    WidgetItem
} from '../types/Widget';
import {
    readTaskCounts,
    resolveNotifyStatus,
    type NotifyStatus,
    type TaskCounts
} from '../utils/claude-tasks';
import { applyColors } from '../utils/colors';
import {
    resolveGitCwd,
    runGit
} from '../utils/git';
import {
    describeUnresolvedPane,
    findSessionPane,
    getLayoutChangedPath,
    readLatestTestRun,
    resolvePaneMode,
    type SessionPane,
    type TestProgressMode,
    type TestRunSummary,
    type TmuxRunner
} from '../utils/test-progress';
import { makeCachedTmuxQuery } from '../utils/tmux-cache';

import { makeModifierText } from './shared/editor-display';
import { isHidden } from './shared/hideable';
import { removeMetadataKeys } from './shared/metadata';
import { renderNumberEditor } from './shared/number-editor';
import {
    getPartColorCode,
    isPartColorsEnabled,
    makePartPainter,
    type ColorPart,
    type PartPaintOptions,
    type PartPainter
} from './shared/part-colors';
import { renderPartColorsEditor } from './shared/part-colors-editor';
import { formatRawOrLabeledValue } from './shared/raw-or-labeled';
import {
    renderStyledBar,
    type BarEnvironment
} from './shared/styled-bar';
import {
    TEST_FIELD_STATES,
    describeTestFields,
    getTestFields,
    hasCustomTestFields,
    joinTestFields,
    type TestField
} from './shared/test-fields';
import { renderTestFieldsEditor } from './shared/test-fields-editor';

const LABEL = 'Tests: ';
const DEFAULT_COLOR = 'cyan';

const NO_RUN_HIDEABLE_STATE: HideableState = { key: 'no-run', label: 'when this project has no test run' };
const STALE_RUN_MS = 30 * 60 * 1000;
const STALE_RUN_HIDEABLE_STATE: HideableState = { key: 'stale-run', label: 'when the latest run ended over 30 minutes ago' };

// Metadata. bar: 'true' while a run goes (the value from before 'always'), or
// 'always' to keep it after the run as the passed/failed share.
const BAR_KEY = 'bar';
const BAR_WIDTH_KEY = 'barWidth';
const BAR_ONLY_KEY = 'barOnly';
const BRACKETS_KEY = 'brackets';
const AGE_KEY = 'age';
const LAYOUT_KEY = 'layout';
const NOTIFY_KEY = 'notify';

const CYCLE_BAR_ACTION = 'cycle-bar';
// The pre-2.24 action name, still handled for anything that sends it
const TOGGLE_BAR_ACTION = 'toggle-bar';
const EDIT_BAR_WIDTH_ACTION = 'edit-bar-width';
const TOGGLE_BAR_ONLY_ACTION = 'toggle-bar-only';
const TOGGLE_BRACKETS_ACTION = 'toggle-brackets';
const CYCLE_AGE_ACTION = 'cycle-age';
const CYCLE_LAYOUT_ACTION = 'cycle-layout';
const CYCLE_NOTIFY_ACTION = 'cycle-notify';
const EDIT_PART_COLORS_ACTION = 'edit-part-colors';
const EDIT_FIELDS_ACTION = 'edit-fields';

export const DEFAULT_BAR_WIDTH = 10;
export const MIN_BAR_WIDTH = 1;
export const MAX_BAR_WIDTH = 40;

export type BarMode = 'off' | 'running' | 'always';
export type AgeStyle = 'ago' | 'short' | 'off';
export type LayoutStyle = 'off' | 'short' | 'long';
export type NotifyStyle = 'both' | 'icon' | 'word';

const BAR_MODES: readonly BarMode[] = ['off', 'running', 'always'];
const AGE_STYLES: readonly AgeStyle[] = ['ago', 'short', 'off'];
const LAYOUT_STYLES: readonly LayoutStyle[] = ['off', 'short', 'long'];
const NOTIFY_STYLES: readonly NotifyStyle[] = ['both', 'icon', 'word'];

export const TEST_PARTS = {
    passed: { key: 'passed', label: 'passed ✓', defaultColor: 'green' },
    failed: { key: 'failed', label: 'failed ✗', defaultColor: 'red' },
    count: { key: 'count', label: 'test numbers', defaultColor: null },
    age: { key: 'age', label: 'time since', defaultColor: null },
    layout: { key: 'layout', label: 'layout', defaultColor: null },
    notifyOff: { key: 'notifyOff', label: 'bell, off', defaultColor: 'brightBlack' },
    notifyTests: { key: 'notifyTests', label: 'bell, tests', defaultColor: 'cyan' },
    notifyAll: { key: 'notifyAll', label: 'bell, all', defaultColor: 'cyan' },
    notifyWord: { key: 'notifyWord', label: 'bell word', defaultColor: 'brightBlack' },
    tasks: { key: 'tasks', label: 'running tasks', defaultColor: 'white' },
    tasksEnded: { key: 'tasksEnded', label: 'ended tasks', defaultColor: 'brightBlack' }
} satisfies Record<string, ColorPart>;
const PART_LIST: ColorPart[] = Object.values(TEST_PARTS);

// md-bell-badge while tasks and tests show, md-bell-ring otherwise
const NOTIFY_ICONS: Record<NotifyStatus, string> = { off: '\u{F0E81}', tests: '\u{F0E81}', all: '\u{F0D59}' };
const NOTIFY_PARTS: Record<NotifyStatus, ColorPart> = { off: TEST_PARTS.notifyOff, tests: TEST_PARTS.notifyTests, all: TEST_PARTS.notifyAll };

const PREVIEW_MODE: TestProgressMode = 'compact-bottom';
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
const PREVIEW_FINISHED_RUN: TestRunSummary = {
    state: 'failed',
    done: 4716,
    passed: 4712,
    failed: 3,
    skipped: 1,
    total: 4716,
    totalEstimated: false,
    counted: true,
    exitStatus: 1,
    endedAt: 0
};
const PREVIEW_AGE_MS = 12 * 60 * 1000;

// Failed tests: green with none, red from the first
export const TEST_PROGRESS_PRESET: ThresholdStop[] = [
    { value: 0, color: 'green' },
    { value: 1, color: 'red' }
];

export function getBarMode(item: WidgetItem): BarMode {
    const value = item.metadata?.[BAR_KEY];
    if (value === 'always') {
        return 'always';
    }
    return value === 'true' ? 'running' : 'off';
}

export function getBarWidth(item: WidgetItem): number {
    const parsed = Number.parseInt(item.metadata?.[BAR_WIDTH_KEY] ?? '', 10);
    return Number.isFinite(parsed) ? Math.min(MAX_BAR_WIDTH, Math.max(MIN_BAR_WIDTH, parsed)) : DEFAULT_BAR_WIDTH;
}

function getAgeStyle(item: WidgetItem): AgeStyle {
    const value = item.metadata?.[AGE_KEY];
    return value === 'short' || value === 'off' ? value : 'ago';
}

function getLayoutStyle(item: WidgetItem): LayoutStyle {
    const value = item.metadata?.[LAYOUT_KEY];
    return value === 'short' || value === 'long' ? value : 'off';
}

const plain: PartPainter = text => text;

function getNotifyStyle(item: WidgetItem): NotifyStyle {
    const value = item.metadata?.[NOTIFY_KEY];
    return value === 'icon' || value === 'word' ? value : 'both';
}

/** The notification status as its bell, its word in parentheses, or both. */
export function formatNotify(status: NotifyStatus, style: NotifyStyle, paint: PartPainter = plain): string {
    const icon = paint(NOTIFY_ICONS[status], NOTIFY_PARTS[status]);
    const word = paint(`(${status})`, TEST_PARTS.notifyWord);
    return style === 'icon' ? icon : style === 'word' ? word : `${icon} ${word}`;
}

function showsField(item: WidgetItem, run: TestRunSummary | null, field: TestField): boolean {
    return getTestFields(item, run?.state === 'running' ? 'running' : 'idle').some(entry => entry.field === field);
}

function hasBrackets(item: WidgetItem): boolean {
    return item.metadata?.[BRACKETS_KEY] !== 'off';
}

function isBarOnly(item: WidgetItem): boolean {
    return item.metadata?.[BAR_ONLY_KEY] === 'true';
}

// Sets a metadata value, leaving the key out at its default
function setValue(item: WidgetItem, key: string, value: string | null): WidgetItem {
    const cleaned = removeMetadataKeys(item, [key]);
    return value === null ? cleaned : { ...cleaned, metadata: { ...cleaned.metadata, [key]: value } };
}

function nextOf<T>(values: readonly T[], current: T): T {
    return values[(values.indexOf(current) + 1) % values.length] ?? current;
}

const BAR_MODE_VALUES: Record<BarMode, string | null> = { off: null, running: 'true', always: 'always' };

// test-progress names runs by the git top level, or the directory itself
// outside git
function getProjectRoot(context: RenderContext): string | null {
    return runGit('rev-parse --show-toplevel', context) ?? resolveGitCwd(context) ?? null;
}

// Draws the bar for a share of the tests, with the colors of its filled and
// empty cells; given only while the bar is shown
export type TestBarDrawer = (percent: number, cellCodes?: { filled: string; empty: string }) => string;

export interface TestRunFormat {
    drawBar?: TestBarDrawer;
    paint?: PartPainter;
    // Keep the bar after the run ends, as the passed share
    barAfterRun?: boolean;
    // Leave out the counts the bar stands for
    barOnly?: boolean;
    brackets?: boolean;
    // The cell colors of a finished run's bar: passed and failed
    finishedCellCodes?: { filled: string; empty: string };
}

const RUN_ITEM: WidgetItem = { id: 'run', type: 'test-progress' };
const RUN_FIELDS = {
    running: [{ field: 'bar', separator: ' ' }, { field: 'progress', separator: ' ' }, { field: 'failed', separator: '' }],
    idle: [{ field: 'bar', separator: ' ' }, { field: 'result', separator: '' }]
} satisfies Record<string, { field: TestField; separator: string }[]>;

/** The run alone, as the default fields show it: [bar] done/total ✗N, or [bar] ✓N / ✗N after. */
export function formatTestRun(run: TestRunSummary, format: TestRunFormat = {}): string {
    const parts: StatusParts = { mode: null, run, now: 0 };
    return joinTestFields(RUN_FIELDS[run.state === 'running' ? 'running' : 'idle'], field => renderTestField(field, RUN_ITEM, parts, format));
}

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** How long ago a run ended, in its largest whole unit: 12m ago, 3h ago (or 12m, 3h). */
export function formatRunAge(endedAt: number, now: number, style: Exclude<AgeStyle, 'off'> = 'ago'): string {
    const age = Math.max(0, now - endedAt);
    const suffix = style === 'ago' ? ' ago' : '';
    if (age < MINUTE_MS) {
        return style === 'ago' ? 'just now' : 'now';
    }
    if (age < HOUR_MS) {
        return `${Math.floor(age / MINUTE_MS)}m${suffix}`;
    }
    if (age < DAY_MS) {
        return `${Math.floor(age / HOUR_MS)}h${suffix}`;
    }
    return `${Math.floor(age / DAY_MS)}d${suffix}`;
}

function findContextPane(context: RenderContext, env: NodeJS.ProcessEnv, tmux: TmuxRunner): SessionPane | null {
    const workspace = context.data?.workspace;
    const dirs = [workspace?.project_dir, context.data?.cwd, workspace?.current_dir].filter((dir): dir is string => typeof dir === 'string');
    return findSessionPane(env, tmux, dirs);
}

// Setting a layout or the notification status touches the file
const cachedTmux = (env: NodeJS.ProcessEnv) => makeCachedTmuxQuery({ env, changedFile: getLayoutChangedPath(env) });

/**
 * The layout a run started from this session would use, or a note when the
 * session's tmux pane can't be told; both null outside tmux.
 */
export function resolveLayout(context: RenderContext, env: NodeJS.ProcessEnv = process.env, tmux: TmuxRunner = cachedTmux(env)): { mode: TestProgressMode | null; layoutNote: string | null } {
    const pane = findContextPane(context, env, tmux);
    if (pane === null) {
        return { mode: null, layoutNote: null };
    }
    if ('unresolved' in pane) {
        return { mode: null, layoutNote: describeUnresolvedPane(pane) };
    }
    return { mode: resolvePaneMode(pane.pane, env, tmux), layoutNote: null };
}

/** The session's notification status; null when its tmux pane can't be told. */
export function resolveNotify(context: RenderContext, env: NodeJS.ProcessEnv = process.env, tmux: TmuxRunner = cachedTmux(env)): NotifyStatus | null {
    const pane = findContextPane(context, env, tmux);
    return pane !== null && 'pane' in pane ? resolveNotifyStatus(pane.pane, env, tmux) : null;
}

/** The layout a run started here would open: short (right) or long (pane right); compact bottom both ways. */
export function formatLayout(mode: TestProgressMode, style: Exclude<LayoutStyle, 'off'>): string {
    // The default pane is the right one
    const name = mode === 'default' ? 'right' : mode;
    if (name.startsWith('compact-')) {
        return name.replace('-', ' ');
    }
    return style === 'long' ? `pane ${name}` : name;
}

interface StatusParts {
    mode: TestProgressMode | null;
    // Shown for the layout when the session's pane can't be told: (none), (2 sessions)
    layoutNote?: string | null;
    notify?: NotifyStatus | null;
    tasks?: TaskCounts | null;
    run: TestRunSummary | null;
    now: number;
}

// The share of a finished run's tests that did not fail, or null without counts
function finishedShare(run: TestRunSummary): number | null {
    const finishedTotal = run.passed + run.failed + run.skipped;
    return run.counted && finishedTotal > 0 ? ((finishedTotal - run.failed) / finishedTotal) * 100 : null;
}

/** One field's text for the run, or null when it has nothing to show. */
export function renderTestField(field: TestField, item: WidgetItem, parts: StatusParts, format: TestRunFormat): string | null {
    const paint = format.paint ?? plain;
    const count = (value: number | string) => paint(String(value), TEST_PARTS.count);
    const run = parts.run;
    const running = run?.state === 'running';
    const finished = run?.state === 'passed' || run?.state === 'failed';
    const brackets = format.brackets ?? true;

    const drawRunBar = (): string | null => {
        if (!format.drawBar || !run?.counted) {
            return null;
        }
        if (running) {
            return run.total !== null && run.total > 0 ? format.drawBar(Math.min(100, (run.done / run.total) * 100)) : null;
        }
        const share = finished && format.barAfterRun ? finishedShare(run) : null;
        return share === null ? null : format.drawBar(share, format.finishedCellCodes);
    };
    const barShown = () => drawRunBar() !== null;

    switch (field) {
        case 'notify':
            return parts.notify ? formatNotify(parts.notify, getNotifyStyle(item), paint) : null;
        case 'tasks': {
            const { running: going = 0, ended = 0 } = parts.tasks ?? {};
            if (going > 0) {
                return paint(String(going), TEST_PARTS.tasks);
            }
            return ended > 0 ? paint(String(ended), TEST_PARTS.tasksEnded) : null;
        }
        case 'layout': {
            const layoutStyle = getLayoutStyle(item);
            if (layoutStyle === 'off') {
                return null;
            }
            if (parts.mode !== null) {
                return paint(formatLayout(parts.mode, layoutStyle), TEST_PARTS.layout);
            }
            return parts.layoutNote ? paint(parts.layoutNote, TEST_PARTS.layout) : null;
        }
        case 'bar': {
            const bar = drawRunBar();
            return bar === null ? null : (brackets ? `[${bar}]` : bar);
        }
        case 'progress': {
            if (!run || run.state === 'aborted') {
                return null;
            }
            if (!run.counted) {
                return running ? 'running' : null;
            }
            if (format.barOnly && barShown()) {
                return null;
            }
            const total = run.total === null ? '' : `/${run.totalEstimated ? '~' : ''}${run.total}`;
            return count(`${run.done}${total}`);
        }
        case 'passed':
            return run?.counted && run.state !== 'aborted' ? `${paint('✓', TEST_PARTS.passed)}${count(run.passed)}` : null;
        case 'failed':
            return run?.counted && run.failed > 0 ? `${paint('✗', TEST_PARTS.failed)}${count(run.failed)}` : null;
        case 'skipped':
            return run?.counted && run.skipped > 0 ? `${count(run.skipped)} skipped` : null;
        case 'total':
            return run?.counted && run.total !== null ? count(`${run.totalEstimated ? '~' : ''}${run.total}`) : null;
        case 'percent': {
            if (!run?.counted) {
                return null;
            }
            const share = running
                ? (run.total !== null && run.total > 0 ? (run.done / run.total) * 100 : null)
                : (finished ? finishedShare(run) : null);
            return share === null ? null : count(`${Math.floor(Math.min(100, share))}%`);
        }
        case 'result': {
            if (!run || running) {
                return null;
            }
            if (run.state === 'aborted') {
                return 'aborted';
            }
            if (!run.counted) {
                return run.state === 'passed'
                    ? paint('✓', TEST_PARTS.passed)
                    : `${paint('✗', TEST_PARTS.failed)} exit ${run.exitStatus ?? '?'}`;
            }
            if (run.state === 'passed') {
                return format.barOnly && barShown() ? paint('✓', TEST_PARTS.passed) : `${paint('✓', TEST_PARTS.passed)}${count(run.passed)}`;
            }
            // The failure count stays even beside the bar: it is the number to act on
            return `${paint('✗', TEST_PARTS.failed)}${count(run.failed)}`;
        }
        case 'age': {
            const ageStyle = getAgeStyle(item);
            const endedAt = run?.endedAt;
            return ageStyle !== 'off' && typeof endedAt === 'number' ? paint(formatRunAge(endedAt, parts.now, ageStyle), TEST_PARTS.age) : null;
        }
    }
}

function formatStatus(item: WidgetItem, parts: StatusParts, format: TestRunFormat): string {
    const state = parts.run?.state === 'running' ? 'running' : 'idle';
    return joinTestFields(getTestFields(item, state), field => renderTestField(field, item, parts, format));
}

function getPaintOptions(settings: Settings | undefined): PartPaintOptions {
    return {
        colorLevel: getColorLevelString(settings?.colorLevel),
        colorsDisabled: settings?.colorLevel === 0
    };
}

function makeRunFormat(item: WidgetItem, settings: Settings, context: RenderContext, active: boolean): TestRunFormat {
    const paintOptions = getPaintOptions(settings);
    const barMode = getBarMode(item);
    const env: BarEnvironment = { item, settings, context };
    const width = getBarWidth(item);
    const drawBar: TestBarDrawer | undefined = barMode === 'off'
        ? undefined
        // The bar shimmers, when animated, for as long as the run goes
        : (percent, cellCodes) => renderStyledBar(percent, env, {
            width,
            modeStyle: 'block',
            active: cellCodes ? false : active,
            filledCode: cellCodes?.filled,
            emptyCode: cellCodes?.empty
        });
    return {
        drawBar,
        paint: makePartPainter(item, paintOptions),
        barAfterRun: barMode === 'always',
        barOnly: isBarOnly(item),
        brackets: hasBrackets(item),
        finishedCellCodes: {
            filled: getPartColorCode(item, TEST_PARTS.passed, paintOptions),
            empty: getPartColorCode(item, TEST_PARTS.failed, paintOptions)
        }
    };
}

const PREVIEW_PASSED_RUN: TestRunSummary = { ...PREVIEW_FINISHED_RUN, state: 'passed', passed: 4715, failed: 0, exitStatus: 0 };

function getPreviewRun(item: WidgetItem): TestRunSummary {
    return getBarMode(item) === 'always' ? PREVIEW_FINISHED_RUN : PREVIEW_RUN;
}

/**
 * The failures to color by: the failed count so far or at the end. A failed
 * run counts at least 1, as its exit can fail with no test failing (a crash,
 * or a runner whose output gave no counts, shown only by its exit), and a
 * passed one without counts 0. Null with no run, an aborted one or a running
 * one without counts.
 */
export function getRunFailures(run: TestRunSummary | null): number | null {
    if (!run || run.state === 'aborted') {
        return null;
    }
    if (run.state === 'running') {
        return run.counted ? run.failed : null;
    }
    const failed = run.counted ? run.failed : 0;
    return run.state === 'failed' ? Math.max(1, failed) : failed;
}

function renderPreview(item: WidgetItem, settings: Settings, context: RenderContext, runOverride?: TestRunSummary): string {
    // With the bar kept after the run, the sample is a finished run, so the
    // passed/failed share and the time since show
    const run = runOverride ?? getPreviewRun(item);
    const format = makeRunFormat(item, settings, context, false);
    return formatRawOrLabeledValue(item, LABEL, formatStatus(item, { mode: PREVIEW_MODE, notify: 'all', tasks: { running: run.state === 'running' ? 4 : 0, ended: 12 }, run, now: PREVIEW_AGE_MS }, format));
}

export class TestProgressWidget implements Widget {
    getDefaultColor(): string { return DEFAULT_COLOR; }
    getDescription(): string { return 'Shows this project\'s latest test run, and optionally the test-progress layout a run would open'; }
    getDetails(): string { return 'The project\'s newest test-progress run: done/total and failures while it runs, ✓ passed or ✗ failed counts after, with how long ago it ended (12m ago, 12m, or not at all). Optionally the layout a run started here would open (right or pane right; set with /ccstatusline:tests or ccstatusline --test-view), a bar while running or also after, and colors for ✓, ✗, the numbers, the time and the layout. Shows nothing until a run exists, unless the layout is shown inside tmux.'; }
    getDisplayName(): string { return 'Test Progress'; }
    getCategory(): string { return 'Environment'; }
    getLabelPrefix(): string { return LABEL; }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        const modifiers: string[] = [];
        const barMode = getBarMode(item);
        if (barMode !== 'off') {
            const extras = [
                barMode === 'always' ? 'always' : null,
                getBarWidth(item) === DEFAULT_BAR_WIDTH ? null : `${getBarWidth(item)}`,
                isBarOnly(item) ? 'only' : null,
                hasBrackets(item) ? null : 'no []'
            ].filter((extra): extra is string => extra !== null);
            modifiers.push(extras.length > 0 ? `bar ${extras.join(' ')}` : 'bar');
        }
        const layoutStyle = getLayoutStyle(item);
        if (layoutStyle !== 'off') {
            modifiers.push(`layout ${layoutStyle}`);
        }
        const notifyStyle = getNotifyStyle(item);
        if (notifyStyle !== 'both') {
            modifiers.push(`bell ${notifyStyle}`);
        }
        const ageStyle = getAgeStyle(item);
        if (ageStyle !== 'ago') {
            modifiers.push(ageStyle === 'off' ? 'no time' : 'time short');
        }
        if (!isPartColorsEnabled(item)) {
            modifiers.push('no part colors');
        }
        for (const state of TEST_FIELD_STATES) {
            if (hasCustomTestFields(item, state)) {
                modifiers.push(`${state}: ${describeTestFields(getTestFields(item, state))}`);
            }
        }
        return {
            displayText: this.getDisplayName(),
            modifierText: makeModifierText(modifiers)
        };
    }

    getCustomKeybinds(item?: WidgetItem): CustomKeybind[] {
        const keybinds: CustomKeybind[] = [
            { key: 'b', label: '(b)ar', action: CYCLE_BAR_ACTION }
        ];
        if (item === undefined || getBarMode(item) !== 'off') {
            keybinds.push(
                { key: 'w', label: 'bar (w)idth', action: EDIT_BAR_WIDTH_ACTION },
                { key: 'n', label: '(n)umbers', action: TOGGLE_BAR_ONLY_ACTION },
                { key: 's', label: '(s)quare brackets', action: TOGGLE_BRACKETS_ACTION }
            );
        }
        keybinds.push(
            { key: 't', label: '(t)ime since', action: CYCLE_AGE_ACTION },
            { key: 'l', label: '(l)ayout', action: CYCLE_LAYOUT_ACTION },
            { key: 'i', label: 'bell (i)con/word', action: CYCLE_NOTIFY_ACTION },
            { key: 'p', label: '(p)art colors', action: EDIT_PART_COLORS_ACTION },
            { key: 'F', label: '(F)ields', action: EDIT_FIELDS_ACTION }
        );
        return keybinds;
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        switch (action) {
            case CYCLE_BAR_ACTION:
            case TOGGLE_BAR_ACTION:
                return setValue(item, BAR_KEY, BAR_MODE_VALUES[nextOf(BAR_MODES, getBarMode(item))]);
            case TOGGLE_BAR_ONLY_ACTION:
                return setValue(item, BAR_ONLY_KEY, isBarOnly(item) ? null : 'true');
            case TOGGLE_BRACKETS_ACTION:
                return setValue(item, BRACKETS_KEY, hasBrackets(item) ? 'off' : null);
            case CYCLE_AGE_ACTION: {
                const next = nextOf(AGE_STYLES, getAgeStyle(item));
                return setValue(item, AGE_KEY, next === 'ago' ? null : next);
            }
            case CYCLE_LAYOUT_ACTION: {
                const next = nextOf(LAYOUT_STYLES, getLayoutStyle(item));
                return setValue(item, LAYOUT_KEY, next === 'off' ? null : next);
            }
            case CYCLE_NOTIFY_ACTION: {
                const next = nextOf(NOTIFY_STYLES, getNotifyStyle(item));
                return setValue(item, NOTIFY_KEY, next === 'both' ? null : next);
            }
            default:
                // The bar width and part colors open editors
                return null;
        }
    }

    renderEditor(props: WidgetEditorProps) {
        if (props.action === EDIT_FIELDS_ACTION) {
            return renderTestFieldsEditor(props, {
                // A run going and one that finished, in the draft's fields
                sample: (draft, state) => {
                    const settings = props.settings;
                    if (!settings) {
                        return '';
                    }
                    const colorLevel = getColorLevelString(settings.colorLevel);
                    const context: RenderContext = { isPreview: true };
                    const run = state === 'running' ? PREVIEW_RUN : PREVIEW_FINISHED_RUN;
                    return applyColors(renderPreview(draft, settings, context, run), draft.color ?? DEFAULT_COLOR, undefined, false, colorLevel, undefined, true);
                }
            });
        }
        if (props.action === EDIT_BAR_WIDTH_ACTION) {
            return renderNumberEditor(props, {
                prompt: 'Bar width in cells',
                min: MIN_BAR_WIDTH,
                max: MAX_BAR_WIDTH,
                get: getBarWidth,
                set: (item, value) => setValue(item, BAR_WIDTH_KEY, value === null || value === DEFAULT_BAR_WIDTH ? null : String(value)),
                hint: `Empty restores ${DEFAULT_BAR_WIDTH}. Press Enter to save, ESC to cancel.`
            });
        }
        return renderPartColorsEditor(props, {
            title: 'Test Progress',
            parts: PART_LIST,
            // A run going and one that passed, so every part shows: the layout,
            // the numbers and ✗ in the first, ✓ and the time since in the second
            sample: (draft) => {
                const settings = props.settings;
                if (!settings) {
                    return '';
                }
                const colorLevel = getColorLevelString(settings.colorLevel);
                const color = (text: string) => applyColors(text, draft.color ?? DEFAULT_COLOR, undefined, false, colorLevel, undefined, true);
                const context: RenderContext = { isPreview: true };
                return `${color(renderPreview(draft, settings, context, PREVIEW_RUN))}   ${color(renderPreview(draft, settings, context, PREVIEW_PASSED_RUN))}`;
            }
        });
    }

    getHideableStates(): HideableState[] {
        return [NO_RUN_HIDEABLE_STATE, STALE_RUN_HIDEABLE_STATE];
    }

    // The failed count, the number to act on whatever fields are shown
    getNumericValue(context: RenderContext, item: WidgetItem): number | null {
        if (context.isPreview) {
            return getRunFailures(getPreviewRun(item));
        }
        const root = getProjectRoot(context);
        return getRunFailures(root ? readLatestTestRun(root) : null);
    }

    getThresholdPreset(_item: WidgetItem): ThresholdStop[] {
        return TEST_PROGRESS_PRESET;
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        if (context.isPreview) {
            return renderPreview(item, settings, context);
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

        // Only asked when shown, and kept a few seconds: it costs a tmux call
        const { mode, layoutNote } = getLayoutStyle(item) === 'off'
            ? { mode: null, layoutNote: null }
            : resolveLayout(context);
        const notify = showsField(item, run, 'notify') ? resolveNotify(context) : null;
        const sessionId = context.data?.session_id;
        const tasks = sessionId && showsField(item, run, 'tasks') ? readTaskCounts(sessionId) : null;
        if (mode === null && layoutNote === null && notify === null && tasks === null && !run) {
            return null;
        }

        const format = makeRunFormat(item, settings, context, run?.state === 'running');
        const status = formatStatus(item, { mode, layoutNote, notify, tasks, run, now }, format);
        // Fields that all have nothing to show leave nothing to label
        return status === '' ? null : formatRawOrLabeledValue(item, LABEL, status);
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(_item: WidgetItem): boolean { return true; }
    hasProgressBar(): boolean { return true; }
    // The part colors, and the bar's gradient and shimmer cells, color
    // themselves; the rest takes the widget's color
    colorsOnlyItsRuns(item: WidgetItem): boolean {
        return isPartColorsEnabled(item) || getBarMode(item) !== 'off';
    }
}
