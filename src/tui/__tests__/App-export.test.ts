import { setDefaultTimeout } from 'bun:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
    type MockInstance
} from 'vitest';

import { DEFAULT_SETTINGS } from '../../types/Settings';
import * as claudeSettings from '../../utils/claude-settings';
import * as config from '../../utils/config';
import * as claudeStatus from '../claude-status';

import {
    KEYS,
    pressKey,
    renderApp,
    setUpAppSandbox,
    type AppSandbox,
    type RenderedApp
} from './helpers/render-app';
import { waitFor } from './helpers/wait-for-ink';

// Each test drives the TUI: under a loaded machine they take far longer than
// bun's 5s default
setDefaultTimeout(30_000);

const LEFT = '\u001B[D';
const DEFAULT_EXPORT_PATH = path.join(os.homedir(), 'ccstatusline-config.json');
// The default path with x typed before its last 5 characters (".json")
const EDITED_PATH = `${DEFAULT_EXPORT_PATH.slice(0, -5)}x.json`;

describe('App Export Config', () => {
    let sandbox: AppSandbox;
    let rendered: RenderedApp;
    let exportSpy: MockInstance<typeof config.exportConfig>;

    // The export writes nowhere: the path is the user's home, and whether it
    // exists is what each test says
    function existing(exists: boolean) {
        vi.spyOn(config, 'findExistingExportTarget').mockImplementation(filePath => exists ? filePath : null);
    }

    async function openExportDialog(): Promise<void> {
        for (const label of ['🎨 Edit Colors', '⚡ Powerline Setup', '🎭 Widget Style', '💻 Terminal Options', '🌐 Global Overrides', '🔧 Configure Status Line', '📤 Export Config']) {
            await pressKey(rendered, KEYS.down, `▶  ${label}`);
        }
        await pressKey(rendered, KEYS.enter, `Path: ${DEFAULT_EXPORT_PATH}`);
        // Moves the cursor, so the typed x goes in mid-path
        for (let i = 0; i < 5; i++) {
            rendered.stdin.write(LEFT);
            await new Promise((resolve) => {
                setTimeout(resolve, 20);
            });
        }
        await pressKey(rendered, 'x', `Path: ${EDITED_PATH}`);
    }

    beforeEach(async () => {
        sandbox = setUpAppSandbox();
        fs.writeFileSync(sandbox.settingsPath, JSON.stringify(DEFAULT_SETTINGS));
        vi.spyOn(claudeStatus, 'loadClaudeStatusLineState').mockResolvedValue({ existingStatusLine: null, refreshInterval: null });
        vi.spyOn(claudeSettings, 'isInstalled').mockResolvedValue(false);
        exportSpy = vi.spyOn(config, 'exportConfig').mockResolvedValue(undefined);
        rendered = renderApp();
        await waitFor(() => {
            expect(rendered.getFrame()).toContain('Main Menu');
        });
    });

    afterEach(() => {
        rendered.cleanup();
        sandbox.restore();
    });

    it('writes a new file straight away', async () => {
        existing(false);
        await openExportDialog();
        await pressKey(rendered, KEYS.enter, `Config exported to ${EDITED_PATH}`);
        expect(exportSpy).toHaveBeenCalledTimes(1);
        expect(exportSpy.mock.calls[0]?.[1]).toBe(EDITED_PATH);
    });

    it('asks before replacing an existing file, and No goes back to the path as typed', async () => {
        existing(true);
        await openExportDialog();
        await pressKey(rendered, KEYS.enter, `${EDITED_PATH} already exists.`);
        expect(rendered.getFrame()).toContain('Overwrite it?');
        expect(exportSpy).not.toHaveBeenCalled();

        await pressKey(rendered, KEYS.down, '▶  No');
        await pressKey(rendered, KEYS.enter, `Path: ${EDITED_PATH}`);
        expect(exportSpy).not.toHaveBeenCalled();

        await pressKey(rendered, KEYS.enter, 'Overwrite it?');
        await pressKey(rendered, KEYS.enter, `Config exported to ${EDITED_PATH}`);
        expect(exportSpy).toHaveBeenCalledTimes(1);
        expect(exportSpy.mock.calls[0]?.[1]).toBe(EDITED_PATH);
    });

    it('says when the file is the settings file in use', async () => {
        vi.spyOn(config, 'isLiveSettingsPath').mockReturnValue(true);
        existing(true);
        await openExportDialog();
        await pressKey(rendered, KEYS.enter, 'It is the settings file this editor reads and saves.');
        expect(exportSpy).not.toHaveBeenCalled();
    });
});
