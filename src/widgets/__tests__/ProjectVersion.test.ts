import type { MockInstance } from 'vitest';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi
} from 'vitest';

import type {
    RenderContext,
    WidgetItem
} from '../../types';
import { DEFAULT_SETTINGS } from '../../types/Settings';
import * as projectVersion from '../../utils/project-version';
import {
    ProjectVersionWidget,
    VERSION_PARTS
} from '../ProjectVersion';

const ITEM: WidgetItem = { id: 'project-version', type: 'project-version' };
const CONTEXT: RenderContext = { data: { cwd: '/repo' } };
const RESOLVED: projectVersion.ProjectVersion = { version: '2.22.0', source: 'package.json', distance: 3, unreleased: true };

function render(item: WidgetItem, context: RenderContext = CONTEXT): string | null {
    return new ProjectVersionWidget().render(item, context, DEFAULT_SETTINGS);
}

function withMetadata(metadata: Record<string, string>): WidgetItem {
    return { ...ITEM, metadata };
}

let resolveSpy: MockInstance<typeof projectVersion.resolveProjectVersion>;

beforeEach(() => {
    resolveSpy = vi.spyOn(projectVersion, 'resolveProjectVersion').mockReturnValue(RESOLVED);
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('ProjectVersionWidget', () => {
    it('describes itself', () => {
        const widget = new ProjectVersionWidget();
        expect(widget.getDisplayName()).toBe('Project Version');
        expect(widget.getCategory()).toBe('Environment');
        expect(widget.getDefaultColor()).toBe('cyan');
        expect(widget.supportsRawValue()).toBe(true);
        expect(widget.getHideableStates()).toEqual([{ key: 'none', label: 'when no version is found', defaultEnabled: true }]);
    });

    it('renders v-prefixed, and bare in raw value mode', () => {
        expect(render(ITEM)).toBe('v2.22.0');
        expect(render({ ...ITEM, rawValue: true })).toBe('2.22.0');
    });

    it('passes the source mode and the markers it needs to the resolver', () => {
        render(withMetadata({ source: 'tag', distance: 'true' }));
        expect(resolveSpy.mock.calls[0]?.[0]).toEqual({ mode: 'tag', wantDistance: true, wantUnreleased: false });
        expect(resolveSpy.mock.calls[0]?.[1]).toMatchObject({ cwd: '/repo' });
    });

    it('appends commits since the tag and the unreleased mark only when enabled', () => {
        expect(render(withMetadata({ distance: 'true' }))).toBe('v2.22.0+3');
        expect(render(withMetadata({ unreleased: 'true' }))).toBe('v2.22.0*');
        expect(render(withMetadata({ distance: 'true', unreleased: 'true' }))).toBe('v2.22.0+3*');
    });

    it('leaves out a distance of zero', () => {
        resolveSpy.mockReturnValue({ ...RESOLVED, distance: 0 });
        expect(render(withMetadata({ distance: 'true' }))).toBe('v2.22.0');
    });

    it('names the source in version-source format', () => {
        expect(render(withMetadata({ format: 'version-source' }))).toBe('v2.22.0 (package.json)');
        resolveSpy.mockReturnValue({ version: '1.0.0', source: 'tag', distance: 0, unreleased: false });
        expect(render(withMetadata({ format: 'version-source' }))).toBe('v1.0.0 (tag)');
    });

    it('hides without a version by default, and says so when the hide state is off', () => {
        resolveSpy.mockReturnValue(null);
        expect(render(ITEM)).toBeNull();
        expect(render(withMetadata({ hide: '' }))).toBe('(no version)');
    });

    it('previews without resolving, showing the enabled markers', () => {
        const preview: RenderContext = { isPreview: true };
        expect(render(withMetadata({ distance: 'true' }), preview)).toBe('v2.22.0+3');
        expect(render(withMetadata({ unreleased: 'true' }), preview)).toBe('v2.23.0*');
        expect(render(withMetadata({ source: 'tag', format: 'version-source' }), preview)).toBe('v2.22.0 (tag)');
        expect(resolveSpy).not.toHaveBeenCalled();
    });

    it('cycles format and source, leaving defaults out of the metadata', () => {
        const widget = new ProjectVersionWidget();
        const sourceFormat = widget.handleEditorAction('cycle-format', ITEM);
        expect(sourceFormat?.metadata).toEqual({ format: 'version-source' });
        expect(widget.handleEditorAction('cycle-format', sourceFormat ?? ITEM)?.metadata).toBeUndefined();

        const manifest = widget.handleEditorAction('cycle-source', ITEM);
        const tag = widget.handleEditorAction('cycle-source', manifest ?? ITEM);
        expect(manifest?.metadata).toEqual({ source: 'manifest' });
        expect(tag?.metadata).toEqual({ source: 'tag' });
        expect(widget.handleEditorAction('cycle-source', tag ?? ITEM)?.metadata).toBeUndefined();
    });

    it('toggles the markers and shows the settings in the editor', () => {
        const widget = new ProjectVersionWidget();
        const distance = widget.handleEditorAction('toggle-distance', ITEM) ?? ITEM;
        const both = widget.handleEditorAction('toggle-unreleased', distance) ?? ITEM;
        expect(both.metadata).toEqual({ distance: 'true', unreleased: 'true' });
        expect(widget.getEditorDisplay(both).modifierText).toBe('(version, auto, +commits, unreleased*)');
        expect(widget.getEditorDisplay(ITEM).modifierText).toBe('(version, auto)');
        expect(widget.handleEditorAction('unknown', ITEM)).toBeNull();
    });

    it('offers f, s, t, u and p', () => {
        expect(new ProjectVersionWidget().getCustomKeybinds().map(keybind => keybind.key)).toEqual(['f', 's', 't', 'u', 'p']);
    });

    it('colors the tag distance and the unreleased mark as parts, back to the widget color after each', () => {
        const settings = { ...DEFAULT_SETTINGS, colorLevel: 3 as const };
        const item = withMetadata({ 'distance': 'true', 'unreleased': 'true', 'color.distance': 'hex:112233', 'color.unreleased': 'hex:445566' });
        expect(new ProjectVersionWidget().render(item, CONTEXT, settings))
            .toBe('v2.22.0\x1b[38;2;17;34;51m+3\x1b[39m\x1b[38;2;68;85;102m*\x1b[39m');
        expect(new ProjectVersionWidget().colorsOnlyItsRuns(item)).toBe(true);
    });

    it('leaves the markers plain with part colors off or at No Color', () => {
        const item = withMetadata({ 'distance': 'true', 'unreleased': 'true', 'color.distance': 'hex:112233', 'partColors': 'off' });
        expect(new ProjectVersionWidget().render(item, CONTEXT, { ...DEFAULT_SETTINGS, colorLevel: 3 })).toBe('v2.22.0+3*');
        expect(new ProjectVersionWidget().colorsOnlyItsRuns(item)).toBe(false);
        expect(new ProjectVersionWidget().getEditorDisplay(item).modifierText).toBe('(version, auto, +commits, unreleased*, no part colors)');
        const colored = withMetadata({ 'distance': 'true', 'color.distance': 'hex:112233' });
        expect(new ProjectVersionWidget().render(colored, CONTEXT, { ...DEFAULT_SETTINGS, colorLevel: 0 })).toBe('v2.22.0+3');
    });

    it('defaults the tag distance to yellow and the unreleased mark to bright red', () => {
        expect(VERSION_PARTS.distance.defaultColor).toBe('yellow');
        expect(VERSION_PARTS.unreleased.defaultColor).toBe('brightRed');
    });
});
