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

import { makeCachedTmuxQuery } from '../tmux-cache';

let cacheDir: string;

beforeEach(() => {
    cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmux-cache-'));
});

afterEach(() => {
    fs.rmSync(cacheDir, { recursive: true, force: true });
});

function setup(answer: string | null, env: NodeJS.ProcessEnv = { TMUX: '/tmp/tmux-1000/default,1,0' }) {
    let time = 1_000_000;
    const run = vi.fn((_args: string[]) => answer);
    const make = () => makeCachedTmuxQuery({ env, run, now: () => time, ttlMs: 5000, cacheDir });
    return {
        run,
        make,
        advance: (ms: number) => {
            time += ms;
        }
    };
}

describe('makeCachedTmuxQuery', () => {
    it('asks again once the watched file changes, whether or not the TTL has passed', () => {
        const changedFile = path.join(cacheDir, 'changed');
        let answer = 'right';
        const run = vi.fn((_args: string[]) => answer);
        const query = makeCachedTmuxQuery({ env: {}, run, now: () => 1_000_000, ttlMs: 5000, cacheDir, changedFile });
        expect(query(['a'])).toBe('right');
        answer = 'left';
        expect(query(['a'])).toBe('right');
        fs.writeFileSync(changedFile, '');
        expect(query(['a'])).toBe('left');
        answer = 'top';
        expect(query(['a'])).toBe('left');
        fs.utimesSync(changedFile, 2_000_000, 2_000_000);
        expect(query(['a'])).toBe('top');
        expect(run).toHaveBeenCalledTimes(3);
    });

    it('reuses an answer across queries made by later processes within the TTL', () => {
        const { run, make, advance } = setup('compact');
        expect(make()(['display-message', '-p', 'x'])).toBe('compact');
        advance(4999);
        expect(make()(['display-message', '-p', 'x'])).toBe('compact');
        expect(run).toHaveBeenCalledTimes(1);
    });

    it('asks again once the TTL has passed, or for other arguments', () => {
        const { run, make, advance } = setup('side');
        const query = make();
        query(['a']);
        query(['b']);
        advance(5000);
        query(['a']);
        expect(run).toHaveBeenCalledTimes(3);
    });

    it('keeps failures too', () => {
        const { run, make } = setup(null);
        expect(make()(['show-environment', 'SSH_CONNECTION'])).toBeNull();
        expect(make()(['show-environment', 'SSH_CONNECTION'])).toBeNull();
        expect(run).toHaveBeenCalledTimes(1);
    });

    it('keeps the answers of each tmux server apart', () => {
        const first = setup('one', { TMUX: '/tmp/tmux-1000/default,1,0' });
        first.make()(['q']);
        const second = setup('two', { TMUX: '/tmp/tmux-1000/other,2,0' });
        expect(second.make()(['q'])).toBe('two');
        expect(second.run).toHaveBeenCalledTimes(1);
    });

    it('ignores an answer stamped in the future (a clock set back)', () => {
        const { run, make, advance } = setup('x');
        make()(['q']);
        advance(-10_000);
        make()(['q']);
        expect(run).toHaveBeenCalledTimes(2);
    });

    it('still answers when the cache cannot be written', () => {
        const blocked = path.join(cacheDir, 'file');
        fs.writeFileSync(blocked, '');
        const run = vi.fn(() => 'v');
        const query = makeCachedTmuxQuery({ env: {}, run, cacheDir: path.join(blocked, 'sub') });
        expect(query(['q'])).toBe('v');
        expect(query(['q'])).toBe('v');
    });
});
