import { setDefaultTimeout } from 'bun:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it
} from 'vitest';

import { PRUNE_STAMP_FILE } from '../utils/cache-prune';

// Runs the entry as a process, which can take seconds on a loaded machine
setDefaultTimeout(30_000);

const entryPath = fileURLToPath(new URL('../ccstatusline.ts', import.meta.url));

let homeDir = '';

describe.skipIf(process.platform === 'win32')('cache prune after a draw', () => {
    beforeEach(() => {
        homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-prune-entry-'));
    });

    afterEach(() => {
        fs.rmSync(homeDir, { recursive: true, force: true });
    });

    it('prunes the cache folder once the line is written', () => {
        const cacheDir = path.join(homeDir, '.cache', 'ccstatusline');
        fs.mkdirSync(cacheDir, { recursive: true });
        fs.writeFileSync(path.join(cacheDir, 'usage.json'), '{}');

        const result = Bun.spawnSync(['bun', entryPath], {
            stdin: Buffer.from(JSON.stringify({ model: { id: 'claude-sonnet-4-5-20250929', display_name: 'Sonnet' } })),
            env: { ...process.env, HOME: homeDir, USERPROFILE: homeDir, CCSTATUSLINE_WIDTH: '120' },
            timeout: 20_000
        });

        expect(result.exitCode).toBe(0);
        expect(result.stdout.toString()).toContain('Sonnet');
        expect(fs.existsSync(path.join(cacheDir, 'usage.json'))).toBe(false);
        expect(fs.existsSync(path.join(cacheDir, PRUNE_STAMP_FILE))).toBe(true);
    });
});
