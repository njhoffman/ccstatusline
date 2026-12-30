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

import { USAGE_REFRESH_FLAG } from '../utils/usage-refresh';

// Runs the entry as a process, which can take seconds on a loaded machine
setDefaultTimeout(30_000);

const entryPath = fileURLToPath(new URL('../ccstatusline.ts', import.meta.url));

let homeDir = '';

describe.skipIf(process.platform === 'win32')('the usage refresh switch', () => {
    beforeEach(() => {
        homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-usage-refresh-entry-'));
    });

    afterEach(() => {
        fs.rmSync(homeDir, { recursive: true, force: true });
    });

    it('runs the refresh alone: no output, no settings, no draw', () => {
        // No lock on disk, so the refresh has nothing to do and makes no request
        const result = Bun.spawnSync(['bun', entryPath, USAGE_REFRESH_FLAG, 'usage', String(Math.floor(Date.now() / 1000) + 30), ''], {
            stdin: Buffer.from('{"model":{"id":"claude-sonnet-4-5"}}'),
            env: { ...process.env, HOME: homeDir, USERPROFILE: homeDir, CLAUDE_CONFIG_DIR: path.join(homeDir, '.claude') },
            timeout: 20_000
        });

        expect(result.exitCode).toBe(0);
        expect(result.stdout.toString()).toBe('');
        expect(result.stderr.toString()).toBe('');
        expect(fs.existsSync(path.join(homeDir, '.config', 'ccstatusline'))).toBe(false);
    });
});
