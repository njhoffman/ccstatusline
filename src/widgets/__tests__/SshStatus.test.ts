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
import * as ssh from '../../utils/ssh';
import { SshStatusWidget } from '../SshStatus';

const ITEM: WidgetItem = { id: 'ssh-status', type: 'ssh-status' };
const CONNECTION: ssh.SshConnection = { clientIp: '203.0.113.7', host: 'devbox', user: 'alice' };
const SSH_GLYPH = '\u{f08c0}';

function render(item: WidgetItem, context: RenderContext = {}): string | null {
    return new SshStatusWidget().render(item, context, DEFAULT_SETTINGS);
}

function withFormat(format: string, extra: Record<string, string> = {}): WidgetItem {
    return { ...ITEM, metadata: { format, ...extra } };
}

beforeEach(() => {
    vi.spyOn(ssh, 'getSshConnection').mockReturnValue(CONNECTION);
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('SshStatusWidget', () => {
    it('describes itself', () => {
        const widget = new SshStatusWidget();
        expect(widget.getDisplayName()).toBe('SSH Connection');
        expect(widget.getCategory()).toBe('Environment');
        expect(widget.getDefaultColor()).toBe('magenta');
        expect(widget.supportsRawValue()).toBe(true);
        expect(widget.supportsColors(ITEM)).toBe(true);
        expect(widget.getEditorDisplay(ITEM)).toEqual({ displayText: 'SSH Connection', modifierText: '(icon)' });
    });

    it('is hidden for a local session', () => {
        vi.spyOn(ssh, 'getSshConnection').mockReturnValue(null);
        for (const format of ['icon', 'icon-host', 'host', 'user-host', 'client', 'word']) {
            expect(render(withFormat(format))).toBeNull();
        }
    });

    it('renders each format', () => {
        expect(render(ITEM)).toBe('🔐');
        expect(render(withFormat('icon-host'))).toBe('🔐 devbox');
        expect(render(withFormat('host'))).toBe('devbox');
        expect(render(withFormat('user-host'))).toBe('alice@devbox');
        expect(render(withFormat('client'))).toBe('203.0.113.7');
        expect(render(withFormat('word'))).toBe('ssh');
    });

    it('drops the icon from icon-host in raw value mode', () => {
        expect(render({ ...withFormat('icon-host'), rawValue: true })).toBe('devbox');
    });

    it('uses the Nerd Font glyph, with room for its overhang, and a custom glyph', () => {
        expect(render({ ...ITEM, metadata: { nerdFont: 'true' } })).toBe(SSH_GLYPH);
        expect(render(withFormat('icon-host', { nerdFont: 'true' }))).toBe(`${SSH_GLYPH}  devbox`);
        expect(render({ ...ITEM, character: 'S', metadata: { nerdFont: 'true' } })).toBe('S');
        expect(render({ ...withFormat('icon-host', { nerdFont: 'true' }), character: '' })).toBe('devbox');
    });

    it('hides the icon format when its glyph is blanked', () => {
        expect(render({ ...ITEM, character: '', metadata: { nerdFont: 'true' } })).toBeNull();
    });

    it('handles a connection known only from SSH_TTY', () => {
        vi.spyOn(ssh, 'getSshConnection').mockReturnValue({ clientIp: null, host: 'devbox', user: '' });
        expect(render(withFormat('client'))).toBe('ssh');
        expect(render(withFormat('user-host'))).toBe('devbox');
    });

    it('previews a connection without probing', () => {
        const probe = vi.spyOn(ssh, 'getSshConnection');
        expect(render(withFormat('user-host'), { isPreview: true })).toBe('user@devbox');
        expect(probe).not.toHaveBeenCalled();
    });

    it('cycles formats and offers Nerd Font and glyph keys only while an icon shows', () => {
        const widget = new SshStatusWidget();
        const formats: (string | undefined)[] = [];
        let item: WidgetItem = ITEM;
        for (let i = 0; i < 6; i++) {
            item = widget.handleEditorAction('cycle-format', item) ?? item;
            formats.push(item.metadata?.format);
        }
        expect(formats).toEqual(['icon-host', 'host', 'user-host', 'client', 'word', undefined]);

        const nerdFontKey = { key: 'n', label: '(n)erd font', action: 'toggle-nerd-font' };
        const glyphKey = { key: 'g', label: '(g)lyph', action: 'edit-symbol-override' };
        expect(widget.getCustomKeybinds(ITEM)).toContainEqual(nerdFontKey);
        expect(widget.getCustomKeybinds(withFormat('host'))).not.toContainEqual(nerdFontKey);
        expect(widget.getCustomKeybinds({ ...withFormat('icon-host'), rawValue: true })).not.toContainEqual(nerdFontKey);
        expect(widget.getCustomKeybinds({ ...ITEM, metadata: { nerdFont: 'true' } })).toContainEqual(glyphKey);
        expect(widget.getCustomKeybinds(ITEM)).not.toContainEqual(glyphKey);
    });
});
