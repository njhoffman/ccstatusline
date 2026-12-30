import * as fs from 'node:fs';
import * as net from 'node:net';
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
    serve,
    type ServerStatus
} from '../render-server';
import {
    formatDuration,
    formatServerStatus,
    requestServerStatus
} from '../render-server-status';

const ENTRY = path.join(import.meta.dir, '..', '..', 'bin.ts');

const STATUS: ServerStatus = {
    pid: 4242,
    startedAt: 0,
    uptimeMs: 3_723_000,
    renders: 120,
    renderMeanMs: 41.6,
    renderP95Ms: 180.2,
    renderSamples: 120,
    abandoned: 3,
    clientTimeouts: 1,
    staleWidgets: 7,
    queueDepth: 2,
    slowestWidgets: [
        { type: 'custom-command', meanMs: 152.3, samples: 50 },
        { type: 'git-branch', meanMs: 2.25, samples: 50 }
    ]
};

describe('--serve-status', () => {
    let dir: string;
    let socketPath: string;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccsl-serve-status-'));
        socketPath = path.join(dir, 'render', 'server.sock');
    });

    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('says so when no server runs', async () => {
        expect(await requestServerStatus(socketPath)).toEqual({ ok: false, message: `No render server is running on ${socketPath}.` });
    });

    it('reads a running server\'s statistics', async () => {
        const served = serve({ socketPath, entryFile: null, idleMs: 300, render: () => Promise.resolve({ stdout: '', stderr: '', code: 0 }) });
        while (!fs.existsSync(socketPath)) {
            await new Promise(resolve => setTimeout(resolve, 10));
        }
        const result = await requestServerStatus(socketPath);
        expect(result.ok && result.status.pid).toBe(process.pid);
        await served;
    });

    it('gives up on a server that never answers, as one older than the request does', async () => {
        fs.mkdirSync(path.dirname(socketPath), { recursive: true });
        const connections: net.Socket[] = [];
        const silent = net.createServer(connection => connections.push(connection));
        await new Promise<void>((resolve) => { silent.listen(socketPath, resolve); });
        const result = await requestServerStatus(socketPath, 200);
        expect(result.ok).toBe(false);
        expect(!result.ok && result.message).toContain('did not answer within 0.2 s');
        for (const connection of connections) {
            connection.destroy();
        }
        await new Promise<void>((resolve) => {
            silent.close(() => { resolve(); });
        });
    });

    it('prints the statistics as a table', () => {
        expect(formatServerStatus(STATUS, '/run/x.sock')).toBe([
            'Server         pid 4242 on /run/x.sock',
            'Uptime         1h 2m 3s',
            'Renders        120',
            'Render time    mean 42 ms, p95 180 ms (last 120)',
            'Abandoned      3 (the client had gone or its deadline had passed)',
            'Timeouts       1 (answered after the client\'s deadline)',
            'Stale widgets  7 (slow widgets shown from their last output)',
            'Queue          2 waiting',
            '',
            'Slowest widgets (mean of recent renders):',
            '  custom-command    152 ms  (50 renders)',
            '  git-branch        2.3 ms  (50 renders)',
            ''
        ].join('\n'));
        expect(formatServerStatus({ ...STATUS, renderSamples: 0, renderMeanMs: null, renderP95Ms: null, slowestWidgets: [] }, '/s')).toContain('Render time    -\n');
        expect(formatServerStatus({ ...STATUS, slowestWidgets: [] }, '/s')).toContain('  none rendered yet\n');
    });

    it('writes durations from seconds up to days', () => {
        expect(formatDuration(0)).toBe('0s');
        expect(formatDuration(61_000)).toBe('1m 1s');
        expect(formatDuration(90_061_000)).toBe('1d 1h 1m 1s');
    });

    it('exits 1 with a message when run with no server', () => {
        // Bun's own spawn: other files spy on node:child_process, and under Bun
        // those spies reach this file
        const run = Bun.spawnSync([process.execPath, ENTRY, '--serve-status'], {
            env: { ...process.env, HOME: dir, CCSTATUSLINE_SOCKET: socketPath }
        });
        expect(run.exitCode).toBe(1);
        expect(run.stdout.toString()).toBe('');
        expect(run.stderr.toString()).toBe(`ccstatusline: No render server is running on ${socketPath}.\n`);
    });
});
