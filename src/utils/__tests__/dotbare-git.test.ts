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
    getDotbareAheadBehind,
    getDotbareBranch,
    getDotbareRepo,
    runDotbareGit
} from '../dotbare-git';

let home: string;
let gitDir: string;
let cachePath: string;

beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'dotbare-git-'));
    gitDir = path.join(home, '.cfg');
    fs.mkdirSync(path.join(gitDir, 'refs', 'remotes', 'origin'), { recursive: true });
    fs.writeFileSync(path.join(gitDir, 'HEAD'), 'ref: refs/heads/master\n');
    cachePath = path.join(home, 'cache.json');
});

afterEach(() => {
    fs.rmSync(home, { recursive: true, force: true });
});

describe('getDotbareRepo', () => {
    it('is ~/.cfg with ~ as work tree, unless DOTBARE_DIR and DOTBARE_TREE say otherwise', () => {
        expect(getDotbareRepo({ homeDir: '/h', env: {} })).toEqual({ gitDir: '/h/.cfg', workTree: '/h' });
        expect(getDotbareRepo({ homeDir: '/h', env: { DOTBARE_DIR: '/d', DOTBARE_TREE: '/t' } })).toEqual({ gitDir: '/d', workTree: '/t' });
    });
});

describe('runDotbareGit', () => {
    it('names the git dir and work tree, and keeps the answer while nothing changes', () => {
        const calls: string[][] = [];
        const run = (args: string[]) => {
            calls.push(args);
            return 'master\n';
        };
        const options = { homeDir: home, env: {}, cachePath, ttlMs: 60_000, now: 1000, run };
        expect(runDotbareGit(['symbolic-ref', 'HEAD'], options)).toBe('master');
        expect(runDotbareGit(['symbolic-ref', 'HEAD'], { ...options, now: 2000 })).toBe('master');
        expect(calls).toEqual([[`--git-dir=${gitDir}`, `--work-tree=${home}`, 'symbolic-ref', 'HEAD']]);
    });

    it('asks again after the TTL, or when a remote-tracking ref moves', () => {
        let answer = '1\t0';
        const run = () => answer;
        const options = { homeDir: home, env: {}, cachePath, ttlMs: 60_000, now: 1000, run };
        expect(runDotbareGit(['rev-list'], options)).toBe('1\t0');
        answer = '0\t0';
        expect(runDotbareGit(['rev-list'], { ...options, now: 70_000 })).toBe('0\t0');
        answer = '0\t2';
        const ref = path.join(gitDir, 'refs', 'remotes', 'origin', 'master');
        fs.writeFileSync(ref, 'x');
        fs.utimesSync(ref, new Date(5000), new Date(5000));
        expect(runDotbareGit(['rev-list'], { ...options, now: 70_001 })).toBe('0\t2');
    });

    it('is null when git fails or prints nothing', () => {
        expect(runDotbareGit(['x'], { homeDir: home, env: {}, cachePath, ttlMs: 0, run: () => { throw new Error('no'); } })).toBeNull();
        expect(runDotbareGit(['y'], { homeDir: home, env: {}, cachePath, ttlMs: 0, run: () => '  \n' })).toBeNull();
    });
});

describe('getDotbareBranch and getDotbareAheadBehind', () => {
    const context = { data: { cwd: '/x' } };

    it('reads the branch, or the short commit in parentheses when HEAD is detached', () => {
        const options = { homeDir: home, env: {}, cachePath, ttlMs: 0 };
        expect(getDotbareBranch(context, { ...options, run: () => 'refs/heads/main' })).toBe('main');
        const detached = (args: string[]) => {
            if (args.includes('symbolic-ref')) {
                throw new Error('detached');
            }
            return 'abc1234';
        };
        expect(getDotbareBranch(context, { ...options, cachePath: path.join(home, 'c2.json'), run: detached })).toBe('(abc1234)');
    });

    it('parses the counts, and is null without an upstream', () => {
        const options = { homeDir: home, env: {}, cachePath, ttlMs: 0 };
        expect(getDotbareAheadBehind(context, { ...options, run: () => '3\t1' })).toEqual({ ahead: 3, behind: 1 });
        expect(getDotbareAheadBehind(context, { ...options, cachePath: path.join(home, 'c3.json'), run: () => { throw new Error('no upstream'); } })).toBeNull();
    });
});
