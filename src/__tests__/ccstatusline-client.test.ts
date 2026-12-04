import {
    spawn,
    spawnSync
} from 'node:child_process';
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
    parseRequest,
    type RenderRequest
} from '../utils/render-server';

const CLIENT = path.join(import.meta.dir, '..', 'ccstatusline-client');

function hasCommand(name: string): boolean {
    return (process.env.PATH ?? '').split(path.delimiter).some(dir => fs.existsSync(path.join(dir, name)));
}

// The client draws through socat; without it there is nothing of its own to test
const describeWithSocat = hasCommand('socat') ? describe : describe.skip;

interface Run {
    stdout: string;
    code: number | null;
}

describeWithSocat('ccstatusline-client', () => {
    let dir: string;
    let socketPath: string;
    let server: net.Server | null;
    let received: RenderRequest[];

    beforeEach(() => {
        dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ccsl-client-')));
        socketPath = path.join(dir, 'server.sock');
        server = null;
        received = [];
        // Stands in for node running dist/ccstatusline.js
        fs.writeFileSync(path.join(dir, 'entry.sh'), [
            'if [ "$1" = --serve ]; then touch "$MARKS/started"; exit 0; fi',
            'printf \'ccstatusline %s:\' "$*"',
            'cat'
        ].join('\n'));
    });

    afterEach(async () => {
        if (server) {
            const closing = server;
            await new Promise<void>((resolve) => {
                closing.close(() => { resolve(); });
            });
        }
        fs.rmSync(dir, { recursive: true, force: true });
    });

    // A server that answers each request with what answer() gives
    async function startServer(answer: string): Promise<void> {
        server = net.createServer((connection) => {
            const chunks: Buffer[] = [];
            connection.on('data', (chunk: Buffer) => {
                chunks.push(chunk);
                const request = parseRequest(Buffer.concat(chunks));
                if (request) {
                    received.push(request);
                    connection.end(answer);
                }
            });
        });
        const listening = server;
        await new Promise<void>((resolve) => { listening.listen(socketPath, resolve); });
    }

    function runClient(args: string[], input: string, env: Record<string, string> = {}): Promise<Run> {
        return new Promise((resolve) => {
            const child = spawn('sh', [CLIENT, ...args], {
                cwd: dir,
                env: {
                    PATH: process.env.PATH ?? '',
                    HOME: dir,
                    MARKS: dir,
                    CCSTATUSLINE_SOCKET: socketPath,
                    CCSTATUSLINE_NODE: 'sh',
                    CCSTATUSLINE_ENTRY: path.join(dir, 'entry.sh'),
                    ...env
                }
            });
            let stdout = '';
            child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString('utf8'); });
            child.on('close', (code) => { resolve({ stdout, code }); });
            child.stdin.end(input);
        });
    }

    it('prints what the server drew, sending the directory, environment and status JSON as they are', async () => {
        await startServer('ok\nline one\nline two\n');
        const run = await runClient([], '{"a":1}\n\n', { FROM_SESSION: 'yes' });

        expect(run).toEqual({ stdout: 'line one\nline two\n', code: 0 });
        expect(received).toHaveLength(1);
        expect(received[0]?.cwd).toBe(dir);
        expect(received[0]?.configPath).toBeNull();
        expect(received[0]?.env.FROM_SESSION).toBe('yes');
        expect(received[0]?.input).toBe('{"a":1}\n\n');
        expect(fs.existsSync(path.join(dir, 'started'))).toBe(false);
    });

    it('passes --config to the server, and to ccstatusline when it draws itself', async () => {
        await startServer('fail\n');
        const run = await runClient(['--config', '/my/settings.json'], '{}');

        expect(received[0]?.configPath).toBe('/my/settings.json');
        expect(run.stdout).toBe('ccstatusline --config /my/settings.json:{}');
    });

    it('draws itself when the server cannot, without starting another', async () => {
        await startServer('fail\n');
        const run = await runClient([], '{}');

        expect(run).toEqual({ stdout: 'ccstatusline :{}', code: 0 });
        expect(fs.existsSync(path.join(dir, 'started'))).toBe(false);
    });

    it('draws itself and starts a server when none answers', async () => {
        const run = await runClient([], '{}');

        expect(run).toEqual({ stdout: 'ccstatusline :{}', code: 0 });
        const deadline = Date.now() + 3000;
        while (!fs.existsSync(path.join(dir, 'started')) && Date.now() < deadline) {
            await new Promise(resolve => setTimeout(resolve, 20));
        }
        expect(fs.existsSync(path.join(dir, 'started'))).toBe(true);
    });

    it('draws itself when a busy server doesn\'t answer in time, without starting another', async () => {
        // Listens, but is still drawing another session's status line
        server = net.createServer(() => undefined);
        const listening = server;
        await new Promise<void>((resolve) => { listening.listen(socketPath, resolve); });

        const started = Date.now();
        const run = await runClient([], '{}', { CCSTATUSLINE_CLIENT_TIMEOUT: '0.3' });

        expect(run).toEqual({ stdout: 'ccstatusline :{}', code: 0 });
        expect(Date.now() - started).toBeLessThan(5000);
        await new Promise(resolve => setTimeout(resolve, 200));
        expect(fs.existsSync(path.join(dir, 'started'))).toBe(false);
    });

    it('starts a server when the socket is left over from one that died', async () => {
        // A bound socket nobody listens on: connecting is refused
        spawnSync('python3', ['-c', 'import socket,sys; socket.socket(socket.AF_UNIX).bind(sys.argv[1])', socketPath]);
        expect(fs.statSync(socketPath).isSocket()).toBe(true);

        const run = await runClient([], '{}');

        expect(run).toEqual({ stdout: 'ccstatusline :{}', code: 0 });
        const deadline = Date.now() + 3000;
        while (!fs.existsSync(path.join(dir, 'started')) && Date.now() < deadline) {
            await new Promise(resolve => setTimeout(resolve, 20));
        }
        expect(fs.existsSync(path.join(dir, 'started'))).toBe(true);
    });

    it('hands any other arguments straight to ccstatusline', async () => {
        await startServer('ok\nnot this\n');
        const run = await runClient(['--hook'], '{"hook_event_name":"PreToolUse"}');

        expect(run.stdout).toBe('ccstatusline --hook:{"hook_event_name":"PreToolUse"}');
        expect(received).toHaveLength(0);
    });
});
