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

import { withCacheLock } from '../cache-lock';

let dir: string;
let cachePath: string;
let lockPath: string;

function makeStale(filePath: string): void {
    const past = new Date(Date.now() - 60_000);
    fs.utimesSync(filePath, past, past);
}

beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-cache-lock-'));
    cachePath = path.join(dir, 'cache.json');
    lockPath = `${cachePath}.lock`;
});

afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
});

describe('withCacheLock', () => {
    it('runs fn under a lock holding its own token, and removes the lock after', () => {
        let token = '';
        expect(withCacheLock(cachePath, () => {
            token = fs.readFileSync(lockPath, 'utf8');
        })).toBe(true);
        expect(token).toMatch(new RegExp(`^${process.pid}-[0-9a-f]{16}$`));
        expect(fs.existsSync(lockPath)).toBe(false);
    });

    it('skips fn while another process holds a fresh lock', () => {
        fs.writeFileSync(lockPath, 'other');
        const fn = vi.fn();
        expect(withCacheLock(cachePath, fn)).toBe(false);
        expect(fn).not.toHaveBeenCalled();
        expect(fs.readFileSync(lockPath, 'utf8')).toBe('other');
    });

    it('takes over a stale lock and leaves nothing of it behind', () => {
        fs.writeFileSync(lockPath, 'crashed');
        makeStale(lockPath);
        let held = '';
        expect(withCacheLock(cachePath, () => {
            held = fs.readFileSync(lockPath, 'utf8');
        })).toBe(true);
        expect(held).not.toBe('crashed');
        expect(held).not.toBe('');
        expect(fs.readdirSync(dir)).toEqual([]);
    });

    it('does not remove a lock another process took over while fn ran', () => {
        expect(withCacheLock(cachePath, () => {
            // Another process judged this lock stale and replaced it
            fs.writeFileSync(lockPath, 'other');
        })).toBe(true);
        expect(fs.readFileSync(lockPath, 'utf8')).toBe('other');
    });

    it('does not take a fresh lock that replaced the stale one it saw', () => {
        fs.writeFileSync(lockPath, 'crashed');
        makeStale(lockPath);
        const realRename = fs.renameSync;
        // Another process steals the stale lock between this one's look at
        // it and its rename
        vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
            if (from === lockPath) {
                fs.unlinkSync(lockPath);
                fs.writeFileSync(lockPath, 'winner');
            }
            realRename(from, to);
        });
        const fn = vi.fn();
        expect(withCacheLock(cachePath, fn)).toBe(false);
        expect(fn).not.toHaveBeenCalled();
        expect(fs.readFileSync(lockPath, 'utf8')).toBe('winner');
        expect(fs.readdirSync(dir)).toEqual(['cache.json.lock']);
    });
});
