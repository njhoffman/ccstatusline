import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import {
    describe,
    expect,
    it
} from 'vitest';

import {
    USAGE_REFRESH_FLAG,
    startUsageRefresh,
    type UsageRefreshDeps
} from '../usage-refresh';

interface SpawnCall {
    command: string;
    args: readonly string[];
    options: unknown;
}

function fakeDeps(overrides: Partial<UsageRefreshDeps> = {}): { deps: UsageRefreshDeps; calls: SpawnCall[]; children: (EventEmitter & { unrefCalled: boolean })[] } {
    const calls: SpawnCall[] = [];
    const children: (EventEmitter & { unrefCalled: boolean })[] = [];
    const spawn = ((command: string, args: readonly string[], options: unknown) => {
        calls.push({ command, args, options });
        const child = Object.assign(new EventEmitter(), {
            unrefCalled: false,
            unref() { child.unrefCalled = true; }
        });
        children.push(child);
        return child as unknown as ChildProcess;
    }) as unknown as UsageRefreshDeps['spawn'];
    return {
        deps: { getExecPath: () => '/usr/bin/node', getScriptPath: () => '/opt/ccstatusline.js', spawn, ...overrides },
        calls,
        children
    };
}

describe('startUsageRefresh', () => {
    it('starts this executable detached with the internal switch and the operands', () => {
        const { deps, calls, children } = fakeDeps();

        expect(startUsageRefresh(['usage', '1767100000', 'sessionUsage'], deps)).toBe(true);

        expect(calls).toEqual([{
            command: '/usr/bin/node',
            args: ['/opt/ccstatusline.js', USAGE_REFRESH_FLAG, 'usage', '1767100000', 'sessionUsage'],
            options: { detached: true, stdio: 'ignore', windowsHide: true }
        }]);
        expect(children[0]?.unrefCalled).toBe(true);
        // A failure to start reported later is handled, not thrown
        expect(() => children[0]?.emit('error', new Error('ENOENT'))).not.toThrow();
    });

    it('reports a refresh it could not start', () => {
        expect(startUsageRefresh(['usage'], fakeDeps({ getScriptPath: () => undefined }).deps)).toBe(false);

        const throwing = fakeDeps({ spawn: (() => { throw new Error('EAGAIN'); }) as unknown as UsageRefreshDeps['spawn'] });
        expect(startUsageRefresh(['usage'], throwing.deps)).toBe(false);
    });
});
