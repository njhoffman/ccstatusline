import chalk from 'chalk';
import {
    afterAll,
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it
} from 'vitest';

import { DEFAULT_SETTINGS } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import { stripSgrCodes } from '../../utils/ansi';
import { resolveNotifyStatus } from '../../utils/claude-tasks';
import { getColorAnsiCode } from '../../utils/colors';
import { getWidget } from '../../utils/widgets';
import {
    TestNotifyWidget,
    formatNotify
} from '../TestNotify';

// Named colors take their codes from chalk, which tests run at level 0
const originalChalkLevel = chalk.level;
beforeAll(() => {
    chalk.level = 2;
});
afterAll(() => {
    chalk.level = originalChalkLevel;
});

const code = (color: string) => getColorAnsiCode(color, 'ansi256');
const END = '\x1b[39m';
const BADGE = '\u{F0E81}';
const RING = '\u{F0D59}';

const widget = new TestNotifyWidget();
const make = (metadata?: Record<string, string>, extra: Partial<WidgetItem> = {}): WidgetItem => ({ id: 'n', type: 'test-notify', metadata, ...extra });
const render = (metadata?: Record<string, string>, extra: Partial<WidgetItem> = {}) => widget.render(make(metadata, extra), {}, DEFAULT_SETTINGS);
const text = (metadata?: Record<string, string>, extra: Partial<WidgetItem> = {}) => {
    const output = render(metadata, extra);
    return output === null ? null : stripSgrCodes(output);
};

describe('TestNotifyWidget', () => {
    const environment = process.env;

    beforeEach(() => {
        process.env = { ...environment, TMUX: '/tmp/none,1,0', TMUX_PANE: '%1', CLAUDE_NOTIFY: 'all' };
    });
    afterEach(() => {
        process.env = environment;
    });

    it('shows the status as its icon and word', () => {
        expect(text()).toBe(`Notify: ${RING} (all)`);
        process.env.CLAUDE_NOTIFY = 'tests';
        expect(text()).toBe(`Notify: ${BADGE} (tests)`);
        process.env.CLAUDE_NOTIFY = 'off';
        expect(text(undefined, { rawValue: true })).toBe(`${BADGE} (off)`);
    });

    it('shows the icon or the word alone, the word with or without parentheses', () => {
        expect(formatNotify('tests', make({ format: 'icon' }))).toBe(BADGE);
        expect(formatNotify('tests', make({ format: 'word' }))).toBe('(tests)');
        expect(formatNotify('tests', make({ format: 'word', plainWord: 'true' }))).toBe('tests');
        expect(formatNotify('tests', make({ plainWord: 'true' }))).toBe(`${BADGE} tests`);
        expect(formatNotify('tests', make({ format: 'nope' }))).toBe(`${BADGE} (tests)`);
    });

    it('takes an icon of its own for each status, and none', () => {
        const icons = { iconOff: 'x', iconAll: '' };
        expect(formatNotify('off', make(icons))).toBe('x (off)');
        expect(formatNotify('tests', make(icons))).toBe(`${BADGE} (tests)`);
        expect(formatNotify('all', make(icons))).toBe('(all)');
        expect(text({ ...icons, format: 'icon' })).toBeNull();
    });

    it('colors each status and the word by their parts', () => {
        expect(render()).toContain(`${code('cyan')}${RING}${END} ${code('brightBlack')}(all)${END}`);
        process.env.CLAUDE_NOTIFY = 'off';
        expect(render({ 'color.off': 'red', 'color.word': 'blue' })).toContain(`${code('red')}${BADGE}${END} ${code('blue')}(off)${END}`);
        expect(render({ partColors: 'off' })).toBe(`Notify: ${BADGE} (off)`);
    });

    it('hides the statuses picked in the hide list only', () => {
        expect(widget.getHideableStates().map(state => state.key)).toEqual(['off', 'tests', 'all']);
        expect(text({ hide: 'all' })).toBeNull();
        expect(text({ hide: 'off,tests' })).toBe(`Notify: ${RING} (all)`);
    });

    it('shows nothing without a tmux server to ask', () => {
        process.env = { ...environment, PATH: '/nonexistent' };
        delete process.env.TMUX;
        delete process.env.TMUX_PANE;
        expect(widget.render(make(), { data: { cwd: '/nonexistent/project' } }, DEFAULT_SETTINGS)).toBeNull();
    });

    it('cycles the format, and offers only the keys the format uses', () => {
        const formats: (string | undefined)[] = [];
        let item = make();
        for (let i = 0; i < 3; i++) {
            item = widget.handleEditorAction('cycle-format', item) ?? item;
            formats.push(item.metadata?.format);
        }
        expect(formats).toEqual(['icon', 'word', undefined]);

        const keys = (metadata?: Record<string, string>) => widget.getCustomKeybinds(make(metadata)).map(keybind => keybind.key);
        expect(keys()).toEqual(['f', 's', 'g', 'p']);
        expect(keys({ format: 'icon' })).toEqual(['f', 'g', 'p']);
        expect(keys({ format: 'word' })).toEqual(['f', 's', 'p']);

        const plain = widget.handleEditorAction('toggle-plain-word', make());
        expect(plain?.metadata).toEqual({ plainWord: 'true' });
        expect(plain && widget.handleEditorAction('toggle-plain-word', plain)?.metadata).toBeUndefined();
        expect(widget.handleEditorAction('edit-symbol-override', make())).toBeNull();
        expect(widget.getEditorDisplay(make({ format: 'word', plainWord: 'true', partColors: 'off' })).modifierText)
            .toBe('(word only, no (), no part colors)');
    });

    it('is registered, and previews a status whatever the session has', () => {
        process.env.CLAUDE_NOTIFY = 'off';
        expect(getWidget('test-notify')).toBeInstanceOf(TestNotifyWidget);
        expect(stripSgrCodes(widget.render(make({ hide: 'all' }), { isPreview: true }, DEFAULT_SETTINGS) ?? '')).toBe(`Notify: ${RING} (all)`);
    });
});

describe('resolveNotifyStatus', () => {
    it('reads the status from tmux, all when unset, after CLAUDE_NOTIFY', () => {
        expect(resolveNotifyStatus('%1', {}, () => 'tests')).toBe('tests');
        expect(resolveNotifyStatus('%1', {}, () => '')).toBe('all');
        expect(resolveNotifyStatus('%1', {}, () => null)).toBeNull();
        expect(resolveNotifyStatus('%1', { CLAUDE_NOTIFY: 'off' }, () => 'all')).toBe('off');
    });
});
