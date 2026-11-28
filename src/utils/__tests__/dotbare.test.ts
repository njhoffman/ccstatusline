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

import {
    findDotbareRoot,
    findDotbareRootCached
} from '../dotbare';

describe('findDotbareRoot', () => {
    let homeDir: string;
    let tracked: Set<string>;

    const makeDir = (...parts: string[]) => {
        const dir = path.join(homeDir, ...parts);
        fs.mkdirSync(dir, { recursive: true });
        return dir;
    };
    const lookup = (env: NodeJS.ProcessEnv = {}) => ({
        homeDir,
        env,
        hasTrackedFiles: (dir: string) => tracked.has(dir)
    });

    beforeEach(() => {
        homeDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-dotbare-')));
        tracked = new Set();
        makeDir('.cfg');
    });

    afterEach(() => {
        fs.rmSync(homeDir, { recursive: true, force: true });
    });

    it('finds the config directory from inside it', () => {
        const root = makeDir('.config', 'tmux');
        tracked.add(root);

        expect(findDotbareRoot(root, lookup())).toBe(root);
        expect(findDotbareRoot(makeDir('.config', 'tmux', 'plugins', 'mine'), lookup())).toBe(root);
    });

    it('handles a dot directory directly in the home directory', () => {
        const root = makeDir('.shell');
        tracked.add(root);

        expect(findDotbareRoot(makeDir('.shell', 'scripts'), lookup())).toBe(root);
    });

    it('takes a directory elsewhere under home only when it holds tracked files', () => {
        const dir = makeDir('notes', 'daily');

        expect(findDotbareRoot(dir, lookup())).toBeNull();
        tracked.add(dir);
        expect(findDotbareRoot(dir, lookup())).toBe(path.join(homeDir, 'notes'));
    });

    it('prefers the nearest ancestor with a VERSION', () => {
        const config = makeDir('.config', 'nvim');
        const project = makeDir('.config', 'nvim', 'lua', 'plugin');
        const inner = makeDir('.config', 'nvim', 'lua', 'plugin', 'src');
        fs.writeFileSync(path.join(project, 'VERSION'), '1.0.0');
        tracked.add(config);

        expect(findDotbareRoot(inner, lookup())).toBe(project);
    });

    it('returns null for an untracked directory', () => {
        expect(findDotbareRoot(makeDir('.config', 'untracked'), lookup())).toBeNull();
    });

    it('returns null without a directory or a dotbare repository', () => {
        const root = makeDir('.config', 'tmux');
        tracked.add(root);

        expect(findDotbareRoot(undefined, lookup())).toBeNull();
        expect(findDotbareRoot(path.join(homeDir, 'missing'), lookup())).toBeNull();
        fs.rmSync(path.join(homeDir, '.cfg'), { recursive: true });
        expect(findDotbareRoot(root, lookup())).toBeNull();
    });

    it.each([
        ['the home directory', []],
        ['~/.config', ['.config']],
        ['downloads', ['Downloads', 'x']],
        ['caches', ['.cache', 'x']],
        ['local data', ['.local', 'share', 'x']],
        ['tmp', ['tmp', 'x']],
        ['a scratchpad', ['work', 'scratchpad', 'x']]
    ])('does not apply to %s', (_name, parts) => {
        const dir = makeDir(...parts);
        tracked.add(dir);

        expect(findDotbareRoot(dir, lookup())).toBeNull();
    });

    it('does not apply outside the home directory', () => {
        const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-dotbare-outside-')));
        try {
            tracked.add(outside);
            expect(findDotbareRoot(outside, lookup())).toBeNull();
        } finally {
            fs.rmSync(outside, { recursive: true, force: true });
        }
    });

    it('resolves symlinks before comparing with the home directory', () => {
        const root = makeDir('.config', 'tmux');
        tracked.add(root);
        const link = path.join(homeDir, 'tmux-link');
        fs.symlinkSync(root, link);

        expect(findDotbareRoot(link, lookup())).toBe(root);
    });

    it('honors DOTBARE_DIR and DOTBARE_TREE', () => {
        const root = makeDir('.config', 'tmux');
        const gitDir = makeDir('elsewhere.git');
        fs.rmSync(path.join(homeDir, '.cfg'), { recursive: true });
        const hasTrackedFiles = vi.fn(() => true);

        expect(findDotbareRoot(root, { homeDir, env: { DOTBARE_DIR: gitDir, DOTBARE_TREE: '/tree' }, hasTrackedFiles })).toBe(root);
        expect(hasTrackedFiles).toHaveBeenCalledWith(root, gitDir, '/tree');
    });
});

describe('findDotbareRootCached', () => {
    let homeDir: string;
    let cachePath: string;
    let root: string;

    beforeEach(() => {
        homeDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-dotbare-cache-')));
        cachePath = path.join(homeDir, 'cache', 'dotbare-cache.json');
        fs.mkdirSync(path.join(homeDir, '.cfg'));
        fs.writeFileSync(path.join(homeDir, '.cfg', 'index'), '');
        root = path.join(homeDir, '.config', 'tmux');
        fs.mkdirSync(root, { recursive: true });
    });

    afterEach(() => {
        fs.rmSync(homeDir, { recursive: true, force: true });
    });

    function find(hasTrackedFiles: () => boolean, ttlMs: number, now: number, dir = root) {
        return findDotbareRootCached(dir, { homeDir, env: {}, hasTrackedFiles, cachePath, ttlMs, now });
    }

    it('reuses an answer within the TTL', () => {
        const hasTrackedFiles = vi.fn(() => true);

        expect(find(hasTrackedFiles, 5000, 1000)).toBe(root);
        expect(find(hasTrackedFiles, 5000, 5000)).toBe(root);
        expect(hasTrackedFiles).toHaveBeenCalledTimes(1);
    });

    it('asks again once the TTL has passed', () => {
        const hasTrackedFiles = vi.fn(() => true);

        find(hasTrackedFiles, 5000, 1000);
        find(hasTrackedFiles, 5000, 7000);
        expect(hasTrackedFiles).toHaveBeenCalledTimes(2);
    });

    it('keeps a no as well as a yes', () => {
        const hasTrackedFiles = vi.fn(() => false);

        expect(find(hasTrackedFiles, 5000, 1000)).toBeNull();
        const asked = hasTrackedFiles.mock.calls.length;
        expect(find(hasTrackedFiles, 5000, 2000)).toBeNull();
        expect(hasTrackedFiles).toHaveBeenCalledTimes(asked);
    });

    it('asks again when the dotbare index changes, even with TTL 0', () => {
        const hasTrackedFiles = vi.fn(() => true);

        find(hasTrackedFiles, 0, 1000);
        find(hasTrackedFiles, 0, 999_999);
        expect(hasTrackedFiles).toHaveBeenCalledTimes(1);

        const index = path.join(homeDir, '.cfg', 'index');
        fs.utimesSync(index, new Date(2001, 0, 1), new Date(2001, 0, 1));
        find(hasTrackedFiles, 0, 1_000_000);
        expect(hasTrackedFiles).toHaveBeenCalledTimes(2);
    });

    it('keeps directories apart', () => {
        const other = path.join(homeDir, '.config', 'i3');
        fs.mkdirSync(other, { recursive: true });

        expect(find(() => true, 5000, 1000)).toBe(root);
        expect(find(() => true, 5000, 1000, other)).toBe(other);
        expect(find(() => false, 5000, 1000)).toBe(root);
    });

    it('treats a torn cache file as empty', () => {
        fs.mkdirSync(path.dirname(cachePath), { recursive: true });
        fs.writeFileSync(cachePath, '{"version": 1, "entr');

        expect(find(() => true, 5000, 1000)).toBe(root);
        expect(JSON.parse(fs.readFileSync(cachePath, 'utf8'))).toEqual(expect.objectContaining({ version: 1 }));
    });

    it('drops the oldest answers past 200 directories', () => {
        for (let index = 0; index < 205; index++) {
            const dir = path.join(homeDir, '.config', `dir-${index}`);
            fs.mkdirSync(dir);
            find(() => true, 5000, index, dir);
        }

        const cache = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as { entries: Record<string, { createdAt: number }> };
        const ages = Object.values(cache.entries).map(entry => entry.createdAt);
        expect(ages).toHaveLength(200);
        expect(Math.min(...ages)).toBe(5);
    });
});
