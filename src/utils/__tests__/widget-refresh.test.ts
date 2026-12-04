import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it
} from 'vitest';

import type { WidgetItem } from '../../types/Widget';
import {
    getDrawIntervalSeconds,
    getWidgetRefreshSeconds,
    loadWidgetOutputs,
    parseRefreshSeconds,
    setWidgetRefreshSeconds
} from '../widget-refresh';

const clock: WidgetItem = { id: 'clock', type: 'session-clock', metadata: { refreshSeconds: '1' } };
const git: WidgetItem = { id: 'git', type: 'git-branch' };

describe('refresh intervals', () => {
    it('reads whole seconds from 1 to 3600 only', () => {
        expect(parseRefreshSeconds('5')).toBe(5);
        expect(parseRefreshSeconds('0')).toBeNull();
        expect(parseRefreshSeconds('3601')).toBeNull();
        expect(parseRefreshSeconds('1.5')).toBeNull();
        expect(parseRefreshSeconds(undefined)).toBeNull();
    });

    it('sets and removes a widget\'s own interval, keeping its other metadata', () => {
        const set = setWidgetRefreshSeconds({ ...git, metadata: { hide: 'no-git' } }, 30);
        expect(set.metadata).toEqual({ hide: 'no-git', refreshSeconds: '30' });
        expect(getWidgetRefreshSeconds(set)).toBe(30);
        expect(setWidgetRefreshSeconds(set, null).metadata).toEqual({ hide: 'no-git' });
        expect(setWidgetRefreshSeconds(clock, null)).toEqual({ id: 'clock', type: 'session-clock' });
    });

    it('has Claude Code draw as often as the shortest interval asks', () => {
        expect(getDrawIntervalSeconds({ lines: [[git]] })).toBeNull();
        expect(getDrawIntervalSeconds({ lines: [[git]], refreshSeconds: 5 })).toBe(5);
        expect(getDrawIntervalSeconds({ lines: [[git, clock]], refreshSeconds: 5 })).toBe(1);
        expect(getDrawIntervalSeconds({ lines: [[setWidgetRefreshSeconds(git, 30)]], refreshSeconds: 5 })).toBe(5);
        expect(getDrawIntervalSeconds({ lines: [[clock]] })).toBe(1);
    });
});

describe('widget outputs', () => {
    let dir: string;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccsl-widget-output-'));
    });

    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });

    const settings = { lines: [[git, clock]], refreshSeconds: 5 };
    const load = (now: number, overrides: Partial<Parameters<typeof loadWidgetOutputs>[0]> = {}) => loadWidgetOutputs({ sessionId: 's1', settings, now, cacheDir: dir, ...overrides });

    // One draw: each widget's reused output, or its render when it is due
    function draw(now: number, render: (item: WidgetItem) => string, width = 100): string[] {
        const outputs = load(now);
        const shown = settings.lines.flat().map((item) => {
            const reused = outputs?.reuse(item, item, width) ?? null;
            if (reused !== null) {
                return reused;
            }
            const text = render(item);
            outputs?.remember(item, item, width, text);
            return text;
        });
        outputs?.save();
        return shown;
    }

    it('renders a widget again once its own interval or the global one has passed', () => {
        const at = (second: number) => (item: WidgetItem) => `${item.id}@${second}`;
        expect(draw(0, at(0))).toEqual(['git@0', 'clock@0']);
        expect(draw(1000, at(1))).toEqual(['git@0', 'clock@1']);
        expect(draw(4000, at(4))).toEqual(['git@0', 'clock@4']);
        // A draw a little early still counts as the fifth second
        expect(draw(4700, at(5))).toEqual(['git@5', 'clock@5']);
        expect(draw(6000, at(6))).toEqual(['git@5', 'clock@6']);
    });

    it('renders at once a widget whose settings or width changed', () => {
        draw(0, item => `${item.id}@0`);
        expect(draw(1000, item => `${item.id}@1`, 80)).toEqual(['git@1', 'clock@1']);

        const outputs = load(2000);
        const edited = { ...git, color: 'red' };
        expect(outputs?.reuse(git, edited, 80)).toBeNull();
        expect(outputs?.reuse(git, git, 80)).toBe('git@1');
    });

    it('keeps each session\'s outputs apart', () => {
        draw(0, item => `${item.id}@0`);
        expect(load(1000, { sessionId: 's2' })?.reuse(git, git, 100)).toBeNull();
    });

    it('does nothing when no interval is set, or without a session', () => {
        expect(loadWidgetOutputs({ sessionId: 's1', settings: { lines: [[git]] }, now: 0, cacheDir: dir })).toBeNull();
        expect(load(0, { sessionId: undefined })).toBeNull();
    });

    it('drops the outputs of widgets no longer in the settings', () => {
        draw(0, item => `${item.id}@0`);
        const outputs = loadWidgetOutputs({ sessionId: 's1', settings: { lines: [[git]], refreshSeconds: 5 }, now: 1000, cacheDir: dir });
        outputs?.save();
        const file = JSON.parse(fs.readFileSync(path.join(dir, 's1.json'), 'utf8')) as { widgets: Record<string, unknown> };
        expect(Object.keys(file.widgets)).toEqual(['git']);
    });
});
