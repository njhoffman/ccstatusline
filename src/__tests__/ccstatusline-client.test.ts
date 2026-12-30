import {
    spawn,
    spawnSync
} from 'node:child_process';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import {
    afterAll,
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

const SCRIPT = path.join(import.meta.dir, '..', 'ccstatusline-client');
const SOURCE = path.join(import.meta.dir, '..', 'ccstatusline-client.c');

function hasCommand(name: string): boolean {
    return (process.env.PATH ?? '').split(path.delimiter).some(dir => fs.existsSync(path.join(dir, name)));
}

// The client draws through socat; without it there is nothing of its own to test
const describeWithSocat = hasCommand('socat') ? describe : describe.skip;

// The compiled client, with the script it falls back on beside it as the build leaves them
let compiledDir: string | null = null;
if (process.platform === 'linux' && hasCommand('cc')) {
    compiledDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ccsl-compiled-')));
    const built = spawnSync('cc', ['-O2', '-Wall', '-Wextra', '-Werror', '-o', path.join(compiledDir, 'ccstatusline-client'), SOURCE], { encoding: 'utf8' });
    if (built.status !== 0) {
        throw new Error(built.stderr);
    }
    fs.copyFileSync(SCRIPT, path.join(compiledDir, 'ccstatusline-client.sh'));
    fs.chmodSync(path.join(compiledDir, 'ccstatusline-client.sh'), 0o755);
}
const CLIENTS: [string, string[]][] = [
    ['script', ['sh', SCRIPT]],
    ...(compiledDir ? [['compiled', [path.join(compiledDir, 'ccstatusline-client')]] satisfies [string, string[]]] : [])
];

afterAll(() => {
    if (compiledDir) {
        fs.rmSync(compiledDir, { recursive: true, force: true });
    }
});

interface Run {
    stdout: string;
    code: number | null;
}

const withoutPid = ({ stdout, code }: Run): Run => ({ stdout, code });

describeWithSocat.each(CLIENTS)('ccstatusline-client (%s)', (kind, command) => {
    let dir: string;
    let socketPath: string;
    let server: net.Server | null;
    let connections: Set<net.Socket>;
    let received: RenderRequest[];

    beforeEach(() => {
        dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ccsl-client-')));
        socketPath = path.join(dir, 'server.sock');
        server = null;
        connections = new Set();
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
            // close() waits for every connection to end, and a server that never
            // reads (busy) or never ends its answer (stops partway) leaves its side
            // open: a paused socket does not see the client's end
            for (const connection of connections) {
                connection.destroy();
            }
            const closing = server;
            await new Promise<void>((resolve, reject) => {
                const stuck = setTimeout(() => {
                    reject(new Error(`test server still had ${connections.size} connection(s) after 2 s`));
                }, 2000);
                closing.close(() => {
                    clearTimeout(stuck);
                    resolve();
                });
            });
        }
        fs.rmSync(dir, { recursive: true, force: true });
    });

    // Listens on the socket with handle() for each connection, keeping each
    // connection until it closes so afterEach can end those still open
    async function listen(handle: (connection: net.Socket) => void): Promise<void> {
        const listening = net.createServer((connection) => {
            connections.add(connection);
            connection.on('close', () => { connections.delete(connection); });
            handle(connection);
        });
        server = listening;
        await new Promise<void>((resolve) => { listening.listen(socketPath, resolve); });
    }

    // A server that answers each request with what answer() gives
    async function startServer(answer: string): Promise<void> {
        await listen((connection) => {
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
    }

    function runClient(args: string[], input: string, env: Record<string, string> = {}): Promise<Run & { pid: number | undefined }> {
        return new Promise((resolve) => {
            const [program = '', ...programArgs] = command;
            const child = spawn(program, [...programArgs, ...args], {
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
            child.on('close', (code) => { resolve({ stdout, code, pid: child.pid }); });
            child.stdin.end(input);
        });
    }

    it('prints what the server drew, sending the directory, environment and status JSON as they are', async () => {
        await startServer('ok\nline one\nline two\n');
        const run = await runClient([], '{"a":1}\n\n', { FROM_SESSION: 'yes', CCSTATUSLINE_CLIENT_PID: '1' });

        expect(withoutPid(run)).toEqual({ stdout: 'line one\nline two\n', code: 0 });
        expect(received).toHaveLength(1);
        expect(received[0]?.cwd).toBe(dir);
        expect(received[0]?.configPath).toBeNull();
        expect(received[0]?.env.FROM_SESSION).toBe('yes');
        expect(received[0]?.input).toBe('{"a":1}\n\n');
        // Its own pid, for the server to find its terminal from, in place of any it was given
        expect(received[0]?.clientPid).toBe(run.pid);
        expect(fs.existsSync(path.join(dir, 'started'))).toBe(false);
    });

    it('sends when it stops waiting, in its place of any deadline it was given', async () => {
        await startServer('ok\nline\n');
        for (const [timeout, waitMs] of [[undefined, 2000], ['0.3', 300], ['05', 5000]] as const) {
            received = [];
            const before = Date.now();
            await runClient([], '{}', { CCSTATUSLINE_CLIENT_DEADLINE: '1', ...(timeout === undefined ? {} : { CCSTATUSLINE_CLIENT_TIMEOUT: timeout }) });
            const after = Date.now();
            const deadline = received[0]?.deadline ?? 0;
            // The script rounds up to the next second where date has no %N
            expect(deadline).toBeGreaterThanOrEqual(before + waitMs - 1);
            expect(deadline).toBeLessThanOrEqual(after + waitMs + 1000);
            expect(received[0]?.env.CCSTATUSLINE_CLIENT_DEADLINE).toBeUndefined();
        }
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

        expect(withoutPid(run)).toEqual({ stdout: 'ccstatusline :{}', code: 0 });
        expect(fs.existsSync(path.join(dir, 'started'))).toBe(false);
    });

    it('draws itself and starts a server when none answers', async () => {
        const run = await runClient([], '{}');

        expect(withoutPid(run)).toEqual({ stdout: 'ccstatusline :{}', code: 0 });
        const deadline = Date.now() + 3000;
        while (!fs.existsSync(path.join(dir, 'started')) && Date.now() < deadline) {
            await new Promise(resolve => setTimeout(resolve, 20));
        }
        expect(fs.existsSync(path.join(dir, 'started'))).toBe(true);
    });

    it('draws itself when a busy server doesn\'t answer in time, without starting another', async () => {
        // Listens, but is still drawing another session's status line
        await listen(() => undefined);

        const started = Date.now();
        const run = await runClient([], '{}', { CCSTATUSLINE_CLIENT_TIMEOUT: '0.3' });

        expect(withoutPid(run)).toEqual({ stdout: 'ccstatusline :{}', code: 0 });
        expect(Date.now() - started).toBeLessThan(5000);
        await new Promise(resolve => setTimeout(resolve, 200));
        expect(fs.existsSync(path.join(dir, 'started'))).toBe(false);
    });

    it('starts a server when the socket is left over from one that died', async () => {
        // A bound socket nobody listens on: connecting is refused
        spawnSync('python3', ['-c', 'import socket,sys; socket.socket(socket.AF_UNIX).bind(sys.argv[1])', socketPath]);
        expect(fs.statSync(socketPath).isSocket()).toBe(true);

        const run = await runClient([], '{}');

        expect(withoutPid(run)).toEqual({ stdout: 'ccstatusline :{}', code: 0 });
        const deadline = Date.now() + 3000;
        while (!fs.existsSync(path.join(dir, 'started')) && Date.now() < deadline) {
            await new Promise(resolve => setTimeout(resolve, 20));
        }
        expect(fs.existsSync(path.join(dir, 'started'))).toBe(true);
    });

    it('carries a status JSON and an answer far larger than a pipe holds', async () => {
        const text = 'x'.repeat(1024 * 1024);
        await startServer(`ok\n${text}`);
        const run = await runClient([], text, { WITH_NEWLINE: 'a\nb' });

        expect(run.stdout === text).toBe(true);
        expect(received[0]?.input === text).toBe(true);
        expect(received[0]?.env.WITH_NEWLINE).toBe('a\nb');

        // And when it draws itself, after reading the status JSON
        fs.rmSync(socketPath, { force: true });
        const own = await runClient([], text);
        expect(own.stdout === `ccstatusline :${text}`).toBe(true);
    });

    it.skipIf(kind === 'script')('draws itself when the server stops partway through its answer', async () => {
        await listen((connection) => { connection.write('ok\nhalf'); });

        const run = await runClient([], '{}', { CCSTATUSLINE_CLIENT_TIMEOUT: '0.3' });
        expect(run.stdout).toBe('ccstatusline :{}');
    });

    it.each(['abc', '0'])('asks the server with a timeout of %s, as with the default', async (timeout) => {
        await startServer('ok\nserved\n');
        const run = await runClient([], '{}', { CCSTATUSLINE_CLIENT_TIMEOUT: timeout });

        expect(run.stdout).toBe('served\n');
        expect(fs.existsSync(path.join(dir, 'started'))).toBe(false);
    });

    it('hands any other arguments straight to ccstatusline', async () => {
        await startServer('ok\nnot this\n');
        const run = await runClient(['--hook'], '{"hook_event_name":"PreToolUse"}');

        expect(run.stdout).toBe('ccstatusline --hook:{"hook_event_name":"PreToolUse"}');
        expect(received).toHaveLength(0);
    });
});

// Only the sh script needs socat: the compiled client asks the server itself, and
// with nothing listening has the script start one, socat or not
describe.skipIf(compiledDir === null)('the compiled ccstatusline-client without socat', () => {
    let dir: string;

    beforeEach(() => {
        dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ccsl-nosocat-')));
        // A PATH with what the script runs, and no socat
        const bin = path.join(dir, 'bin');
        fs.mkdirSync(bin);
        for (const name of ['sh', 'cat', 'touch', 'setsid', 'nohup', 'env']) {
            const found = (process.env.PATH ?? '').split(path.delimiter).map(entry => path.join(entry, name)).find(file => fs.existsSync(file));
            if (found) {
                fs.symlinkSync(found, path.join(bin, name));
            }
        }
        fs.writeFileSync(path.join(dir, 'entry.sh'), [
            'if [ "$1" = --serve ]; then touch "$MARKS/started"; exit 0; fi',
            'printf \'ccstatusline %s:\' "$*"',
            'cat'
        ].join('\n'));
    });

    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('draws itself and starts a server when none answers', async () => {
        const run = await new Promise<{ stdout: string; code: number | null }>((resolve) => {
            const child = spawn(path.join(compiledDir ?? '', 'ccstatusline-client'), [], {
                cwd: dir,
                env: {
                    PATH: path.join(dir, 'bin'),
                    HOME: dir,
                    MARKS: dir,
                    CCSTATUSLINE_SOCKET: path.join(dir, 'server.sock'),
                    CCSTATUSLINE_NODE: 'sh',
                    CCSTATUSLINE_ENTRY: path.join(dir, 'entry.sh')
                }
            });
            let stdout = '';
            child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString('utf8'); });
            child.on('close', (code) => { resolve({ stdout, code }); });
            child.stdin.end('{}');
        });

        expect(run).toEqual({ stdout: 'ccstatusline :{}', code: 0 });
        const deadline = Date.now() + 3000;
        while (!fs.existsSync(path.join(dir, 'started')) && Date.now() < deadline) {
            await new Promise(resolve => setTimeout(resolve, 20));
        }
        expect(fs.existsSync(path.join(dir, 'started'))).toBe(true);
    });
});
