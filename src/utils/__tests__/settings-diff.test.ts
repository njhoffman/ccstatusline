import {
    describe,
    expect,
    it
} from 'vitest';

import {
    DEFAULT_SETTINGS,
    type Settings
} from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import {
    describeSettingsChange,
    diffSettings,
    getWidgetName,
    summarizeSettingsChanges
} from '../settings-diff';

function withLines(lines: WidgetItem[][], overrides: Partial<Settings> = {}): Settings {
    return { ...DEFAULT_SETTINGS, ...overrides, lines };
}

function describeDiff(original: Settings, current: Settings): string[] {
    return diffSettings(original, current).map(describeSettingsChange);
}

const model: WidgetItem = { id: 'm', type: 'model', color: 'cyan' };
const branch: WidgetItem = { id: 'b', type: 'git-branch', color: 'magenta' };
const separator: WidgetItem = { id: 's', type: 'separator' };
const changes: WidgetItem = { id: 'c', type: 'git-changes' };

describe('diffSettings', () => {
    it('finds nothing between equal settings', () => {
        const settings = withLines([[model, separator, branch], []]);
        expect(diffSettings(settings, structuredClone(settings))).toEqual([]);
    });

    it('ignores the schema versions and the update message', () => {
        const original = withLines([[model]]);
        const current = { ...original, version: 99, forkVersion: 99, updatemessage: { message: 'new', remaining: 1 } };
        expect(diffSettings(original, current)).toEqual([]);
    });

    it('names widgets added and removed on a line', () => {
        const original = withLines([[model, separator, branch]]);
        const current = withLines([[model, branch, changes]]);

        expect(describeDiff(original, current)).toEqual([
            'Line 1: Separator removed',
            'Line 1: Git Changes added'
        ]);
    });

    it('names the options that changed on a widget', () => {
        const original = withLines([[model, branch]]);
        const current = withLines([[{ ...model, color: 'red', bold: true }, { ...branch, metadata: { hide: 'no-git' } }]]);

        expect(describeDiff(original, current)).toEqual([
            'Line 1: Model color, bold changed',
            'Line 1: Git Branch hide states changed'
        ]);
    });

    it('names a metadata key it has no label for by the key', () => {
        const original = withLines([[{ ...model, metadata: { label: 'M' } }]]);
        const current = withLines([[{ ...model, metadata: { label: 'Mod', fooBar: '1' } }]]);

        expect(describeDiff(original, current)).toEqual(['Line 1: Model label, fooBar changed']);
    });

    it('reports a widget whose type the picker changed as replaced', () => {
        const original = withLines([[model]]);
        const current = withLines([[{ ...model, type: 'git-branch' }]]);

        expect(describeDiff(original, current)).toEqual(['Line 1: Model replaced by Git Branch']);
    });

    it('lists the options that changed along with a replaced type', () => {
        const original = withLines([[{ ...model, metadata: { label: 'M' } }]]);
        const current = withLines([[{ ...model, type: 'git-branch' }]]);

        expect(describeDiff(original, current)).toEqual(['Line 1: Model replaced by Git Branch, label changed']);
    });

    it('reports one widget moved when two swap places', () => {
        const original = withLines([[model, separator, branch]]);
        const current = withLines([[branch, model, separator]]);

        expect(describeDiff(original, current)).toEqual(['Line 1: Git Branch moved']);
    });

    it('does not count widgets shifted by an insert as moved', () => {
        const original = withLines([[model, branch]]);
        const current = withLines([[changes, model, branch]]);

        expect(describeDiff(original, current)).toEqual(['Line 1: Git Changes added']);
    });

    it('reports a widget that moved and changed both ways', () => {
        const original = withLines([[model, separator, branch]]);
        const current = withLines([[{ ...branch, color: 'red' }, model, separator]]);

        expect(describeDiff(original, current)).toEqual([
            'Line 1: Git Branch moved',
            'Line 1: Git Branch color changed'
        ]);
    });

    it('reports a line added at the end with its widget count', () => {
        const original = withLines([[model]]);
        const current = withLines([[model], [branch, changes]]);

        expect(describeDiff(original, current)).toEqual(['Line 2 added (2 widgets)']);
    });

    it('reports a removed middle line as removed, not as the later lines changed', () => {
        const original = withLines([[model], [branch], [changes]]);
        const current = withLines([[model], [changes]]);

        expect(describeDiff(original, current)).toEqual(['Line 2 removed (1 widget)']);
    });

    it('reports two lines that swap places as one moved', () => {
        const original = withLines([[model], [branch]]);
        const current = withLines([[branch], [model]]);

        const found = diffSettings(original, current);
        expect(found.map(describeSettingsChange)).toEqual(['Line 1 moved to line 2']);
        expect(summarizeSettingsChanges(found)).toBe('1 line moved');
    });

    it('reports an empty line that swaps with a full one as moved', () => {
        const original = withLines([[], [branch]]);
        const current = withLines([[branch], []]);

        expect(describeDiff(original, current)).toEqual(['Line 1 moved to line 2']);
    });

    it('reports a moved line whose widgets changed on the line it moved to', () => {
        const original = withLines([[model], [branch]]);
        const current = withLines([[{ ...branch, color: 'red' }], [model]]);

        expect(describeDiff(original, current)).toEqual(['Line 1 moved to line 2', 'Line 1: Git Branch color changed']);
    });

    it('reports widgets added to an empty line on that line', () => {
        const original = withLines([[model], [], []]);
        const current = withLines([[model], [branch], []]);

        expect(describeDiff(original, current)).toEqual(['Line 2: Git Branch added']);
    });

    it('reports a cleared line as its widgets removed', () => {
        const original = withLines([[model, branch], []]);
        const current = withLines([[], []]);

        expect(describeDiff(original, current)).toEqual([
            'Line 1: Model removed',
            'Line 1: Git Branch removed'
        ]);
    });

    it('numbers changes by the line they are on now', () => {
        const original = withLines([[model], [branch]]);
        const current = withLines([[branch, changes]]);

        expect(describeDiff(original, current)).toEqual([
            'Line 1 removed (1 widget)',
            'Line 1: Git Changes added'
        ]);
    });

    it('pairs widgets with a repeated id in order', () => {
        const original = withLines([[model, { ...model }]]);
        const current = withLines([[model, { ...model, color: 'red' }]]);

        expect(describeDiff(original, current)).toEqual(['Line 1: Model color changed']);
    });

    it('shows old and new values of plain global settings', () => {
        const original = withLines([[model]], { colorLevel: 2, globalBold: false, defaultSeparator: '|' });
        const current = withLines([[model]], { colorLevel: 3, globalBold: true, defaultSeparator: undefined });

        expect(describeDiff(original, current)).toEqual([
            'Color level: 256 colors → truecolor',
            'Global bold: off → on',
            'Default separator: "|" → default'
        ]);
    });

    it('names a global setting without values when they are not plain', () => {
        const original = withLines([[model]], { numberFormat: undefined });
        const current = withLines([[model]], { numberFormat: { style: 'compact' } } as Partial<Settings>);

        expect(describeDiff(original, current)).toEqual(['Number format changed']);
    });

    it('reports each changed powerline option', () => {
        const original = withLines([[model]]);
        const current = withLines([[model]], { powerline: { ...DEFAULT_SETTINGS.powerline, enabled: true, theme: 'nord', separators: ['\uE0B4'] } });

        expect(describeDiff(original, current)).toEqual([
            'Powerline: off → on',
            'Powerline separators changed',
            'Powerline theme: default → "nord"'
        ]);
    });

    it('reports a setting key it has no label for by the key', () => {
        const original = withLines([[model]]);
        const current = { ...withLines([[model]]), someFutureKey: 5 } as Settings;

        expect(describeDiff(original, current)).toEqual(['someFutureKey: default → 5']);
    });

    it('lists line changes before global settings', () => {
        const original = withLines([[model]], { widgetStyle: 'classic' });
        const current = withLines([[model, branch]], { widgetStyle: 'bubble' });

        expect(describeDiff(original, current)).toEqual([
            'Line 1: Git Branch added',
            'Widget style: "classic" → "bubble"'
        ]);
    });
});

describe('getWidgetName', () => {
    it('uses the display name, and the type for an unknown widget', () => {
        expect(getWidgetName(model)).toBe('Model');
        expect(getWidgetName({ id: 'f', type: 'flex-separator' })).toBe('Flex Separator');
        expect(getWidgetName({ id: 'x', type: 'not-a-widget' })).toBe('not-a-widget');
    });
});

describe('summarizeSettingsChanges', () => {
    it('is null with nothing changed', () => {
        expect(summarizeSettingsChanges([])).toBeNull();
    });

    it('counts widgets per line, then lines, then settings', () => {
        const original = withLines([[model, branch], [changes]], { globalBold: false });
        const current = withLines(
            [[{ ...model, color: 'red' }, { ...branch, bold: true }], [changes], [separator]],
            { globalBold: true }
        );

        expect(summarizeSettingsChanges(diffSettings(original, current)))
            .toBe('2 widgets changed on line 1, 1 line added, 1 setting changed');
    });

    it('counts a widget that moved and changed once', () => {
        const original = withLines([[model, separator, branch]]);
        const current = withLines([[{ ...branch, color: 'red' }, model, separator]]);

        expect(summarizeSettingsChanges(diffSettings(original, current))).toBe('1 widget changed on line 1');
    });

    it('counts removed widgets and removed lines', () => {
        const original = withLines([[model, branch], [changes], [separator]]);
        const current = withLines([[model], [changes]]);

        expect(summarizeSettingsChanges(diffSettings(original, current)))
            .toBe('1 widget changed on line 1, 1 line removed');
    });
});
