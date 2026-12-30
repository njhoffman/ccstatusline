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
    ORPHANED_TEMP_AFTER_MS,
    PRUNE_STAMP_FILE,
    UNUSED_AFTER_MS,
    maybePruneCaches,
    pruneCaches
} from '../cache-prune';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-30T12:00:00Z');

let root: string;

function file(relative: string, ageMs: number, atimeAgeMs = ageMs): string {
    const filePath = path.join(root, relative);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, '{}');
    fs.utimesSync(filePath, (NOW - atimeAgeMs) / 1000, (NOW - ageMs) / 1000);
    return filePath;
}

function exists(relative: string): boolean {
    return fs.existsSync(path.join(root, relative));
}

beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-prune-test-'));
});

afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
});

describe('pruneCaches', () => {
    const OLD = UNUSED_AFTER_MS + DAY_MS;
    const RECENT = UNUSED_AFTER_MS - DAY_MS;

    it('deletes the files of each family unused for two weeks, and keeps the rest', () => {
        const families = [
            'account-email-0123456789abcdef.json',
            'account-email-0123456789abcdef.lock',
            'account-email-0123456789abcdef.inflight',
            'skills/skills-0f8e2b4a-1c2d-4e5f-8a9b-0c1d2e3f4a5b.jsonl',
            'git-review/git-review-0dae3ce873053a92.json',
            'git-review/git-review-0dae3ce873053a92.json.lock',
            'git-review/git-review-0dae3ce873053a92.json.failed',
            'git-cache/git-0554858fa2ced90a.json'
        ];
        for (const name of families) {
            file(name, OLD);
        }
        file('skills/skills-recent.jsonl', RECENT);
        file('git-cache/git-1111111111111111.json', RECENT);

        pruneCaches(root, NOW);

        for (const name of families) {
            expect(exists(name)).toBe(false);
        }
        expect(exists('skills/skills-recent.jsonl')).toBe(true);
        expect(exists('git-cache/git-1111111111111111.json')).toBe(true);
    });

    it('counts a recent read as use', () => {
        // Written once a month ago, read by today's renders
        file('account-email-0123456789abcdef.json', OLD, DAY_MS);

        pruneCaches(root, NOW);

        expect(exists('account-email-0123456789abcdef.json')).toBe(true);
    });

    it('leaves files outside the families alone, however old', () => {
        const others = [
            'usage-c1b42f318ffafc79.json',
            'usage-account.json',
            'account-email.json',
            'terminal-width.json',
            'skills/notes.txt',
            'git-review/other.json',
            'transcript-scans/abc.bin',
            'compile-cache/file.tmp',
            'render/server.sock.tmp'
        ];
        for (const name of others) {
            file(name, 365 * DAY_MS);
        }

        pruneCaches(root, NOW);

        for (const name of others) {
            expect(exists(name)).toBe(true);
        }
    });

    it('deletes temp files a day old in the cache folder and its folders', () => {
        file('daily.json.1234.0a1b2c3d4e5f.tmp', ORPHANED_TEMP_AFTER_MS + 60_000);
        file('transcript-scans/abc.bin.4321.tmp', ORPHANED_TEMP_AFTER_MS + 60_000);
        file('widget-output/abc.json.99.tmp', ORPHANED_TEMP_AFTER_MS + 60_000);
        // A write in progress
        file('transcript-scans/def.bin.555.tmp', 1000);

        pruneCaches(root, NOW);

        expect(exists('daily.json.1234.0a1b2c3d4e5f.tmp')).toBe(false);
        expect(exists('transcript-scans/abc.bin.4321.tmp')).toBe(false);
        expect(exists('widget-output/abc.json.99.tmp')).toBe(false);
        expect(exists('transcript-scans/def.bin.555.tmp')).toBe(true);
    });

    it('deletes the legacy usage.json at once', () => {
        file('usage.json', 0);

        pruneCaches(root, NOW);

        expect(exists('usage.json')).toBe(false);
    });

    it('does nothing without a cache folder', () => {
        expect(() => { pruneCaches(path.join(root, 'missing'), NOW); }).not.toThrow();
    });
});

describe('maybePruneCaches', () => {
    it('prunes at most once a day, stamping when it does', () => {
        file('usage.json', 0);

        expect(maybePruneCaches(NOW, root)).toBe(true);
        expect(exists('usage.json')).toBe(false);
        expect(fs.statSync(path.join(root, PRUNE_STAMP_FILE)).mtimeMs).toBe(NOW);

        file('usage.json', 0);
        expect(maybePruneCaches(NOW + DAY_MS - 1000, root)).toBe(false);
        expect(exists('usage.json')).toBe(true);

        expect(maybePruneCaches(NOW + DAY_MS + 1000, root)).toBe(true);
        expect(exists('usage.json')).toBe(false);
    });

    it('prunes again when the stamp is dated ahead of the clock', () => {
        file(PRUNE_STAMP_FILE, -DAY_MS);
        file('usage.json', 0);

        expect(maybePruneCaches(NOW, root)).toBe(true);
        expect(exists('usage.json')).toBe(false);
    });

    it('creates nothing when there is no cache folder', () => {
        const missing = path.join(root, 'missing');

        expect(maybePruneCaches(NOW, missing)).toBe(false);
        expect(fs.existsSync(missing)).toBe(false);
    });
});
