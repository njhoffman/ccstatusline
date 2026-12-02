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

import {
    getSessionCachePath,
    readSessionCache,
    writeSessionCache
} from '../session-cache';

describe('session cache', () => {
    let dir: string;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-session-cache-'));
    });

    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('writes and reads a session\'s state', () => {
        writeSessionCache(dir, '2b6e1f0a-1c2d-4e5f-8a9b-0c1d2e3f4a5b', { a: 1 });

        expect(readSessionCache(dir, '2b6e1f0a-1c2d-4e5f-8a9b-0c1d2e3f4a5b')).toEqual({ a: 1 });
        expect(readSessionCache(dir, 'other')).toBeNull();
    });

    it('keeps an odd session id inside the folder', () => {
        const filePath = getSessionCachePath(dir, '../../etc/passwd');

        expect(path.dirname(filePath)).toBe(dir);
        expect(path.basename(filePath)).toMatch(/^[0-9a-f]{32}\.json$/);
    });

    it('reads a torn file as no state', () => {
        fs.writeFileSync(path.join(dir, 's.json'), '{"a":');

        expect(readSessionCache(dir, 's')).toBeNull();
    });

    it('prunes sessions untouched for a week when a new session first writes', () => {
        writeSessionCache(dir, 'old', { a: 1 });
        writeSessionCache(dir, 'recent', { a: 1 });
        const eightDaysAgo = (Date.now() - 8 * 24 * 60 * 60 * 1000) / 1000;
        fs.utimesSync(path.join(dir, 'old.json'), eightDaysAgo, eightDaysAgo);

        // An existing session's write leaves the folder alone
        writeSessionCache(dir, 'recent', { a: 2 });
        expect(fs.existsSync(path.join(dir, 'old.json'))).toBe(true);

        writeSessionCache(dir, 'new', { a: 1 });
        expect(fs.readdirSync(dir).sort()).toEqual(['new.json', 'recent.json']);
    });
});
