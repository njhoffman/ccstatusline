import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi
} from 'vitest';

import type { RenderContext } from '../../types/RenderContext';
import {
    DEFAULT_SETTINGS,
    type Settings
} from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import {
    RENDER_RESERVE_MS,
    clearWidgetTimes,
    deferWidgetRefresh,
    enableWidgetTimes,
    getWidgetTimeStats,
    isBudgetShortFor,
    isSlowWidget,
    measureWidget,
    recordWidgetTime,
    resetRenderBudget,
    runDeferredRefreshes,
    setRenderDeadline
} from '../render-budget';
import { preRenderAllWidgets } from '../renderer';
import { loadWidgetOutputs } from '../widget-refresh';
import { getWidget } from '../widgets';

afterEach(() => {
    resetRenderBudget();
    clearWidgetTimes();
    vi.restoreAllMocks();
});

describe('the render budget', () => {
    it('takes custom commands and git widgets as slow', () => {
        expect(isSlowWidget('custom-command')).toBe(true);
        expect(isSlowWidget('git-branch')).toBe(true);
        expect(isSlowWidget('model')).toBe(false);
        expect(isSlowWidget('custom-text')).toBe(false);
    });

    it('is never short without a deadline, or for a widget that is not slow', () => {
        recordWidgetTime('git-status', 500);
        expect(isBudgetShortFor('git-status', 0)).toBe(false);
        setRenderDeadline(1000);
        expect(isBudgetShortFor('model', 999)).toBe(false);
    });

    it('is short once the time left is under the type\'s median recent render plus the reserve', () => {
        for (const ms of [100, 300, 200, 5000, 250]) {
            recordWidgetTime('custom-command', ms);
        }
        // Median 250
        setRenderDeadline(10_000);
        expect(isBudgetShortFor('custom-command', 10_000 - 250 - RENDER_RESERVE_MS)).toBe(false);
        expect(isBudgetShortFor('custom-command', 10_000 - 250 - RENDER_RESERVE_MS + 1)).toBe(true);
        // A type with no renders yet: the reserve alone
        expect(isBudgetShortFor('git-sha', 10_000 - RENDER_RESERVE_MS)).toBe(false);
        expect(isBudgetShortFor('git-sha', 10_000 - RENDER_RESERVE_MS + 1)).toBe(true);
        // Past the deadline
        expect(isBudgetShortFor('git-sha', 20_000)).toBe(true);
    });

    it('records widget times only once turned on, keeping each type\'s recent renders', () => {
        measureWidget('git-branch', () => 'x');
        expect(getWidgetTimeStats()).toEqual([]);

        enableWidgetTimes();
        expect(measureWidget('git-branch', () => 'x')).toBe('x');
        for (let i = 0; i < 60; i++) {
            recordWidgetTime('custom-command', i < 10 ? 1000 : 10);
        }
        const stats = getWidgetTimeStats();
        expect(stats.map(stat => stat.type)).toEqual(['custom-command', 'git-branch']);
        // Only the last 50: the ten slow ones have gone
        expect(stats[0]).toEqual({ type: 'custom-command', meanMs: 10, samples: 50 });
    });

    it('runs the deferred refreshes once, past one that throws, and forgets them on reset', () => {
        const ran: string[] = [];
        deferWidgetRefresh(() => { throw new Error('command failed'); });
        deferWidgetRefresh(() => { ran.push('second'); });
        expect(runDeferredRefreshes()).toBe(2);
        expect(ran).toEqual(['second']);
        expect(runDeferredRefreshes()).toBe(0);

        deferWidgetRefresh(() => { ran.push('dropped'); });
        resetRenderBudget();
        expect(runDeferredRefreshes()).toBe(0);
        expect(ran).toEqual(['second']);
    });
});

describe('slow widgets when the client cannot wait', () => {
    let dir: string;
    const command: WidgetItem = { id: 'cmd', type: 'custom-command', commandPath: 'true' };
    const text: WidgetItem = { id: 'txt', type: 'custom-text', customText: 'hi' };
    const settings: Settings = { ...DEFAULT_SETTINGS, colorLevel: 0, lines: [[command, text]] };

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccsl-render-budget-'));
    });

    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });

    const keepLast = (item: WidgetItem) => isSlowWidget(item.type);

    function draw(output: string, now: number): string[] {
        const widget = getWidget('custom-command');
        if (!widget) {
            throw new Error('no custom-command widget');
        }
        vi.spyOn(widget, 'render').mockReturnValue(output);
        const widgetOutputs = loadWidgetOutputs({ sessionId: 's1', settings, now, cacheDir: dir, keepLast }) ?? undefined;
        const context: RenderContext = { isPreview: false, terminalWidth: 100, widgetOutputs };
        const shown = preRenderAllWidgets(settings.lines, settings, context)[0]?.map(widget => widget.content) ?? [];
        widgetOutputs?.save();
        return shown;
    }

    it('keeps their last output without a refresh interval, written only when it changes', () => {
        expect(loadWidgetOutputs({ sessionId: 's1', settings, now: 0, cacheDir: dir })).toBeNull();
        expect(loadWidgetOutputs({ sessionId: 's1', settings: { ...settings, lines: [[text]] }, now: 0, cacheDir: dir, keepLast })).toBeNull();

        draw('one', 0);
        const file = path.join(dir, 's1.json');
        const written = fs.statSync(file).mtimeMs;
        const outputs = loadWidgetOutputs({ sessionId: 's1', settings, now: 1000, cacheDir: dir, keepLast });
        // No interval: reuse() renders every draw, last() has it however old
        expect(outputs?.reuse(command, command, 100)).toBeNull();
        expect(outputs?.last(command, command, 100)).toBe('one');
        expect(outputs?.last(command, command, 80)).toBeNull();
        expect(outputs?.last(text, text, 100)).toBeNull();

        fs.utimesSync(file, new Date(0), new Date(0));
        draw('one', 2000);
        expect(fs.statSync(file).mtimeMs).toBe(0);
        draw('two', 3000);
        expect(fs.statSync(file).mtimeMs).not.toBe(written);
    });

    it('shows their last output when time is short, and renders them again when the refreshes run', () => {
        draw('first', 0);

        // Out of time: the last output, and a refresh queued
        setRenderDeadline(Date.now());
        expect(draw('second', 1000)).toEqual(['first', 'hi']);
        expect(runDeferredRefreshes()).toBe(1);
        resetRenderBudget();

        // The refresh saved the fresh output, which a short render shows next
        setRenderDeadline(Date.now());
        expect(draw('third', 2000)).toEqual(['second', 'hi']);
        resetRenderBudget();

        // With time to spare, it renders
        setRenderDeadline(Date.now() + 60_000);
        expect(draw('fourth', 3000)).toEqual(['fourth', 'hi']);
        expect(runDeferredRefreshes()).toBe(0);
    });

    it('renders a slow widget with no last output, short of time or not', () => {
        setRenderDeadline(Date.now());
        expect(draw('fresh', 0)).toEqual(['fresh', 'hi']);
        expect(runDeferredRefreshes()).toBe(0);
    });
});
