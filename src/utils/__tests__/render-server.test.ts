import * as fs from 'node:fs';
import * as net from 'node:net';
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

import type { PipedResult } from '../../piped';
import * as renderBudget from '../render-budget';
import {
    CLIENT_DEADLINE_ENV,
    CLIENT_PID_ENV,
    PROTOCOL,
    STATUS_PROTOCOL,
    answerRequest,
    getSocketPath,
    parseRequest,
    preparePrivateSocketDirectory,
    replaceEnvironment,
    serve,
    type ServerStatus
} from '../render-server';
import * as terminal from '../terminal';

function request(fields: { cwd: string; config?: string; env: Record<string, string>; input: string }): Buffer {
    const env = Object.entries(fields.env).map(([key, value]) => `${key}=${value}\0`).join('');
    return Buffer.from(`${PROTOCOL}\0${fields.cwd}\0${fields.config ?? ''}\0${env}\0${fields.input}\0`);
}

// Sends a request without closing its side (as the client's socat does), reads until the server closes
function send(socketPath: string, body: Buffer): Promise<string> {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        const client = net.connect(socketPath, () => { client.write(body); });
        client.on('data', (chunk: Buffer) => chunks.push(chunk));
        client.on('end', () => { resolve(Buffer.concat(chunks).toString('utf8')); });
        client.on('error', reject);
    });
}

async function waitFor(check: () => boolean, ms = 3000): Promise<void> {
    const deadline = Date.now() + ms;
    while (!check()) {
        if (Date.now() > deadline) {
            throw new Error('timed out');
        }
        await new Promise(resolve => setTimeout(resolve, 10));
    }
}

const ok = (stdout: string): PipedResult => ({ stdout, stderr: '', code: 0 });

describe('parseRequest', () => {
    it('reads the directory, config, environment and status JSON', () => {
        const parsed = parseRequest(request({ cwd: '/repo', config: '/c.json', env: { A: '1', B: 'x=y' }, input: '{"a":1}\n' }));
        expect(parsed).toEqual({ cwd: '/repo', configPath: '/c.json', env: { A: '1', B: 'x=y' }, input: '{"a":1}\n', clientPid: null, deadline: null });
    });

    it('reads an empty status JSON, and one with text of any kind', () => {
        expect(parseRequest(request({ cwd: '/repo', env: { A: '1' }, input: '' }))?.input).toBe('');
        expect(parseRequest(request({ cwd: '/répo', env: { A: 'ü' }, input: '{"a":"日本"}' }))).toEqual({ cwd: '/répo', configPath: null, env: { A: 'ü' }, input: '{"a":"日本"}', clientPid: null, deadline: null });
    });

    it('takes the client\'s pid out of the environment it sends', () => {
        const parsed = parseRequest(request({ cwd: '/repo', env: { A: '1', [CLIENT_PID_ENV]: '4321' }, input: '{}' }));
        expect(parsed?.clientPid).toBe(4321);
        expect(parsed?.env).toEqual({ A: '1' });

        for (const value of ['', '0', '-5', '12x', '99999999999999999999']) {
            const odd = parseRequest(request({ cwd: '/repo', env: { [CLIENT_PID_ENV]: value }, input: '{}' }));
            expect(odd?.clientPid).toBeNull();
            expect(odd?.env).toEqual({});
        }
    });

    it('takes the client\'s deadline out of the environment it sends', () => {
        const parsed = parseRequest(request({ cwd: '/repo', env: { A: '1', [CLIENT_DEADLINE_ENV]: '1767225600123', [CLIENT_PID_ENV]: '7' }, input: '{}' }));
        expect(parsed?.deadline).toBe(1767225600123);
        expect(parsed?.env).toEqual({ A: '1' });

        for (const value of ['', '0', '-5', '12.5', '1e12', '99999999999999999999']) {
            const odd = parseRequest(request({ cwd: '/repo', env: { [CLIENT_DEADLINE_ENV]: value }, input: '{}' }));
            expect(odd?.deadline).toBeNull();
            expect(odd?.env).toEqual({});
        }
    });

    it('takes every cut of a request as not all there yet', () => {
        const whole = request({ cwd: '/repo', config: '/c.json', env: { A: '1', B: '' }, input: '{"a":1}' });
        for (let length = 0; length < whole.length; length++) {
            expect(parseRequest(whole.subarray(0, length))).toBeNull();
        }
    });

    it('takes an empty config field as no --config', () => {
        expect(parseRequest(request({ cwd: '/repo', env: {}, input: '{}' }))?.configPath).toBeNull();
    });

    it('turns down another protocol, a missing directory or a cut-off environment', () => {
        expect(parseRequest(Buffer.from('ccstatusline-render 2\0/repo\0\0\0{}'))).toBeNull();
        expect(parseRequest(Buffer.from(`${PROTOCOL}\0\0\0\0{}`))).toBeNull();
        expect(parseRequest(Buffer.from(`${PROTOCOL}\0/repo\0\0A=1\0`))).toBeNull();
        // The status JSON's closing NUL not there yet, or more after it
        expect(parseRequest(Buffer.from(`${PROTOCOL}\0/repo\0\0\0{}`))).toBeNull();
        expect(parseRequest(Buffer.from(`${PROTOCOL}\0/repo\0\0\0{}\0x`))).toBeNull();
    });
});

describe('answerRequest', () => {
    const savedEnv = { ...process.env };
    const savedCwd = process.cwd();
    const parsed = (fields: Parameters<typeof request>[0]) => parseRequest(request(fields));

    afterEach(() => {
        replaceEnvironment(savedEnv);
        process.chdir(savedCwd);
    });

    it('renders in the client\'s environment and directory only', async () => {
        const dir = fs.realpathSync(os.tmpdir());
        const answer = await answerRequest(
            parsed({ cwd: dir, env: { ONLY_THIS: 'yes' }, input: '{}' }),
            input => Promise.resolve(ok(`${input} ${process.cwd()} ${process.env.ONLY_THIS ?? ''} ${process.env.PATH ?? 'no PATH'}\n`))
        );
        expect(answer).toBe(`ok\n{} ${dir} yes no PATH\n`);
    });

    it('looks for the terminal above the client, or above itself for a client that sends no pid', async () => {
        const startPids: (number | null)[] = [];
        const setStart = vi.spyOn(terminal, 'setTerminalProbeStartPid');
        const reset = vi.spyOn(terminal, 'resetTerminalWidthCache');
        const draw = () => {
            startPids.push(setStart.mock.calls.at(-1)?.[0] ?? null);
            // Set after the reset, which would undo it
            expect(reset.mock.invocationCallOrder.at(-1) ?? 0).toBeLessThan(setStart.mock.invocationCallOrder.at(-1) ?? 0);
            return Promise.resolve(ok(''));
        };

        await answerRequest(parsed({ cwd: os.tmpdir(), env: { [CLIENT_PID_ENV]: '4321' }, input: '{}' }), draw);
        await answerRequest(parsed({ cwd: os.tmpdir(), env: {}, input: '{}' }), draw);
        expect(startPids).toEqual([4321, null]);
        vi.restoreAllMocks();
    });

    it('gives the render the client\'s deadline, and a render without one none', async () => {
        const deadlines: (number | null)[] = [];
        const draw = () => {
            deadlines.push(renderBudget.getRenderDeadline());
            return Promise.resolve(ok(''));
        };
        await answerRequest(parsed({ cwd: os.tmpdir(), env: { [CLIENT_DEADLINE_ENV]: '1767225600123' }, input: '{}' }), draw);
        await answerRequest(parsed({ cwd: os.tmpdir(), env: {}, input: '{}' }), draw);
        expect(deadlines).toEqual([1767225600123, null]);
    });

    it('replaces the last request\'s environment whole', async () => {
        const drawn = async (env: Record<string, string>) => {
            let seen: Record<string, string | undefined> = {};
            await answerRequest(parsed({ cwd: os.tmpdir(), env, input: '{}' }), () => {
                seen = { ...process.env };
                return Promise.resolve(ok(''));
            });
            return seen;
        };

        expect(await drawn({ KEPT: 'a', CHANGED: '1', GONE: 'x' })).toEqual({ KEPT: 'a', CHANGED: '1', GONE: 'x' });
        expect(await drawn({ KEPT: 'a', CHANGED: '2', EMPTY: '', ADDED: 'é\n=' })).toEqual({ KEPT: 'a', CHANGED: '2', EMPTY: '', ADDED: 'é\n=' });
        expect(await drawn({ KEPT: 'a' })).toEqual({ KEPT: 'a' });
    });

    it('fails a render that fails or throws, and a directory that is gone, so the client renders itself', async () => {
        const dir = os.tmpdir();
        expect(await answerRequest(parsed({ cwd: dir, env: {}, input: '{}' }), () => Promise.resolve({ stdout: '', stderr: 'bad', code: 1 }))).toBe('fail\n');
        expect(await answerRequest(parsed({ cwd: dir, env: {}, input: '{}' }), () => Promise.reject(new Error('boom')))).toBe('fail\n');
        expect(await answerRequest(parsed({ cwd: path.join(dir, 'no-such-dir-ccsl'), env: {}, input: '{}' }), () => Promise.resolve(ok('x')))).toBe('fail\n');
        expect(await answerRequest(parseRequest(Buffer.from('nonsense')), () => Promise.resolve(ok('x')))).toBe('fail\n');
    });
});

describe('serve', () => {
    let dir: string;
    let socketPath: string;
    const env = { HOME: os.homedir() };

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccsl-serve-'));
        socketPath = path.join(dir, 'render', 'server.sock');
    });

    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });

    const savedEnv = { ...process.env };
    const savedCwd = process.cwd();
    afterEach(() => {
        replaceEnvironment(savedEnv);
        process.chdir(savedCwd);
    });

    it('answers a request at a time, and leaves the socket to the user alone', async () => {
        let running = 0;
        let most = 0;
        const served = serve({
            socketPath,
            entryFile: null,
            idleMs: 300,
            render: async (input) => {
                running++;
                most = Math.max(most, running);
                await new Promise(resolve => setTimeout(resolve, 20));
                running--;
                return ok(`drew ${input}\n`);
            }
        });
        await waitFor(() => fs.existsSync(socketPath));
        expect(fs.statSync(path.dirname(socketPath)).mode & 0o777).toBe(0o700);

        const answers = await Promise.all(['a', 'b', 'c'].map(input => send(socketPath, request({ cwd: dir, env, input }))));
        expect(answers).toEqual(['ok\ndrew a\n', 'ok\ndrew b\n', 'ok\ndrew c\n']);
        expect(most).toBe(1);

        // Idle: closes and removes its socket
        await served;
        expect(fs.existsSync(socketPath)).toBe(false);
    });

    it('leaves a server that already answers alone, and replaces a socket nobody answers on', async () => {
        const first = serve({ socketPath, entryFile: null, idleMs: 400, render: () => Promise.resolve(ok('first\n')) });
        await waitFor(() => fs.existsSync(socketPath));
        await serve({ socketPath, entryFile: null, idleMs: 400, render: () => Promise.resolve(ok('second\n')) });
        expect(await send(socketPath, request({ cwd: dir, env, input: '' }))).toBe('ok\nfirst\n');
        await first;

        // A file left where the socket goes, as by a server that was killed
        fs.writeFileSync(socketPath, '');
        const replaced = serve({ socketPath, entryFile: null, idleMs: 200, render: () => Promise.resolve(ok('new\n')) });
        await waitFor(() => fs.existsSync(socketPath) && fs.statSync(socketPath).isSocket());
        expect(await send(socketPath, request({ cwd: dir, env, input: '' }))).toBe('ok\nnew\n');
        await replaced;
    });

    it('starts one server when two start together beside a stale socket', async () => {
        fs.mkdirSync(path.dirname(socketPath), { recursive: true, mode: 0o700 });
        fs.writeFileSync(socketPath, '');
        const done: string[] = [];
        const first = serve({ socketPath, entryFile: null, idleMs: 600, render: () => Promise.resolve(ok('first\n')) }).then(() => { done.push('first'); });
        const second = serve({ socketPath, entryFile: null, idleMs: 600, render: () => Promise.resolve(ok('second\n')) }).then(() => { done.push('second'); });
        await waitFor(() => fs.existsSync(socketPath) && fs.statSync(socketPath).isSocket());
        await new Promise(resolve => setTimeout(resolve, 50));

        // One gave way at once; the other serves, and nothing is left listening unreachable
        expect(done).toHaveLength(1);
        expect(await send(socketPath, request({ cwd: dir, env, input: '' }))).toBe(done[0] === 'first' ? 'ok\nsecond\n' : 'ok\nfirst\n');
        expect(fs.existsSync(`${socketPath}.starting`)).toBe(false);
        await Promise.all([first, second]);
    });

    it('takes over a start lock left by a server that died while starting', async () => {
        const lock = `${socketPath}.starting`;
        fs.mkdirSync(lock, { recursive: true, mode: 0o700 });
        const old = new Date(Date.now() - 60_000);
        fs.utimesSync(lock, old, old);

        const served = serve({ socketPath, entryFile: null, idleMs: 200, render: () => Promise.resolve(ok('line\n')) });
        await waitFor(() => fs.existsSync(socketPath));
        expect(await send(socketPath, request({ cwd: dir, env, input: '' }))).toBe('ok\nline\n');
        await served;
    });

    it('lets one of two servers take over a start lock left behind', async () => {
        const lock = `${socketPath}.starting`;
        fs.mkdirSync(lock, { recursive: true, mode: 0o700 });
        const old = new Date(Date.now() - 60_000);
        fs.utimesSync(lock, old, old);
        const done: string[] = [];
        const first = serve({ socketPath, entryFile: null, idleMs: 400, render: () => Promise.resolve(ok('first\n')) }).then(() => { done.push('first'); });
        const second = serve({ socketPath, entryFile: null, idleMs: 400, render: () => Promise.resolve(ok('second\n')) }).then(() => { done.push('second'); });
        await waitFor(() => fs.existsSync(socketPath) && fs.statSync(socketPath).isSocket());
        await new Promise(resolve => setTimeout(resolve, 50));

        expect(done).toHaveLength(1);
        expect(fs.readdirSync(path.dirname(socketPath)).filter(name => name.includes('.stale-'))).toEqual([]);
        await Promise.all([first, second]);
    });

    it('stays up for a request that comes in as its idle time runs out', async () => {
        const served = serve({
            socketPath,
            entryFile: null,
            idleMs: 150,
            render: () => new Promise(resolve => setTimeout(() => { resolve(ok('slow\n')); }, 400))
        });
        await waitFor(() => fs.existsSync(socketPath));
        const answered = send(socketPath, request({ cwd: dir, env, input: '' }));
        await new Promise(resolve => setTimeout(resolve, 300));
        // Past the idle time, still rendering: still there for the next draw
        expect(fs.existsSync(socketPath)).toBe(true);
        expect(await answered).toBe('ok\nslow\n');
        expect(fs.existsSync(socketPath)).toBe(true);
        await served;
    });

    it('runs its housekeeping after each answer, in that request\'s environment, and survives it throwing', async () => {
        const seen: (string | undefined)[] = [];
        const served = serve({
            socketPath,
            entryFile: null,
            idleMs: 300,
            render: () => Promise.resolve(ok('line\n')),
            afterAnswer: () => {
                seen.push(process.env.HOUSEKEEPING_PROBE);
                throw new Error('housekeeping failed');
            }
        });
        await waitFor(() => fs.existsSync(socketPath));
        expect(await send(socketPath, request({ cwd: dir, env: { ...env, HOUSEKEEPING_PROBE: 'one' }, input: '' }))).toBe('ok\nline\n');
        expect(await send(socketPath, request({ cwd: dir, env: { ...env, HOUSEKEEPING_PROBE: 'two' }, input: '' }))).toBe('ok\nline\n');
        expect(seen).toEqual(['one', 'two']);
        await served;
    });

    // Asks for the statistics the way --serve-status does
    async function askStatus(): Promise<ServerStatus> {
        const answer = await new Promise<string>((resolve, reject) => {
            const chunks: Buffer[] = [];
            const client = net.connect(socketPath, () => { client.write(`${STATUS_PROTOCOL}\0`); });
            client.on('data', (chunk: Buffer) => chunks.push(chunk));
            client.on('end', () => { resolve(Buffer.concat(chunks).toString('utf8')); });
            client.on('error', reject);
        });
        expect(answer.startsWith('ok\n')).toBe(true);
        return JSON.parse(answer.slice(3)) as ServerStatus;
    }

    it('skips a request whose deadline passed while it waited, answering fail, and counts it', async () => {
        const drawn: string[] = [];
        const served = serve({
            socketPath,
            entryFile: null,
            idleMs: 400,
            render: async (input) => {
                drawn.push(input);
                await new Promise(resolve => setTimeout(resolve, 150));
                return ok(`drew ${input}\n`);
            }
        });
        await waitFor(() => fs.existsSync(socketPath));

        const slow = send(socketPath, request({ cwd: dir, env, input: 'slow' }));
        await new Promise(resolve => setTimeout(resolve, 20));
        // Gives up 50 ms from now, while the slow one still draws
        const late = send(socketPath, request({ cwd: dir, env: { ...env, [CLIENT_DEADLINE_ENV]: String(Date.now() + 50) }, input: 'late' }));
        // Plenty of time
        const patient = send(socketPath, request({ cwd: dir, env: { ...env, [CLIENT_DEADLINE_ENV]: String(Date.now() + 60_000) }, input: 'patient' }));

        expect(await Promise.all([slow, late, patient])).toEqual(['ok\ndrew slow\n', 'fail\n', 'ok\ndrew patient\n']);
        expect(drawn).toEqual(['slow', 'patient']);
        // A probe that connects and leaves, as another server starting does, is no draw
        await new Promise<void>((resolve) => {
            const probe = net.connect(socketPath, () => {
                probe.destroy();
                resolve();
            });
        });
        await new Promise(resolve => setTimeout(resolve, 50));
        const status = await askStatus();
        expect(status.renders).toBe(2);
        expect(status.abandoned).toBe(1);
        expect(status.clientTimeouts).toBe(0);
        await served;
    });

    it('counts an answer written after the client\'s deadline as a client timeout', async () => {
        const served = serve({
            socketPath,
            entryFile: null,
            idleMs: 300,
            render: async () => {
                await new Promise(resolve => setTimeout(resolve, 120));
                return ok('line\n');
            }
        });
        await waitFor(() => fs.existsSync(socketPath));
        expect(await send(socketPath, request({ cwd: dir, env: { ...env, [CLIENT_DEADLINE_ENV]: String(Date.now() + 40) }, input: '' }))).toBe('ok\nline\n');
        const status = await askStatus();
        expect(status.clientTimeouts).toBe(1);
        expect(status.abandoned).toBe(0);
        await served;
    });

    it('answers a status request at once, with the queue behind the draw in progress', async () => {
        renderBudget.clearWidgetTimes();
        let release: () => void = () => undefined;
        const served = serve({
            socketPath,
            entryFile: null,
            idleMs: 300,
            render: async (input) => {
                renderBudget.recordWidgetTime('custom-command', 40);
                renderBudget.recordWidgetTime('git-branch', 4);
                if (input === 'held') {
                    await new Promise<void>((resolve) => { release = resolve; });
                }
                return ok(`drew ${input}\n`);
            }
        });
        await waitFor(() => fs.existsSync(socketPath));
        const first = await askStatus();
        expect(first).toMatchObject({ pid: process.pid, renders: 0, renderMeanMs: null, renderP95Ms: null, abandoned: 0, clientTimeouts: 0, staleWidgets: 0, queueDepth: 0 });
        expect(first.uptimeMs).toBeGreaterThanOrEqual(0);

        const held = send(socketPath, request({ cwd: dir, env, input: 'held' }));
        const queued = send(socketPath, request({ cwd: dir, env, input: 'queued' }));
        await new Promise(resolve => setTimeout(resolve, 50));
        expect((await askStatus()).queueDepth).toBe(1);
        release();
        expect(await Promise.all([held, queued])).toEqual(['ok\ndrew held\n', 'ok\ndrew queued\n']);

        const last = await askStatus();
        expect(last.renders).toBe(2);
        expect(last.renderSamples).toBe(2);
        expect(last.renderMeanMs).toBeGreaterThan(0);
        expect(last.renderP95Ms).toBeGreaterThanOrEqual(last.renderMeanMs ?? 0);
        expect(last.queueDepth).toBe(0);
        expect(last.slowestWidgets.map(widget => widget.type)).toEqual(['custom-command', 'git-branch']);
        renderBudget.clearWidgetTimes();
        await served;
    });

    it('renders the widgets a short render left stale after writing its answer', async () => {
        const events: string[] = [];
        const served = serve({
            socketPath,
            entryFile: null,
            idleMs: 300,
            render: () => {
                renderBudget.deferWidgetRefresh(() => { events.push(`refresh in ${process.env.REFRESH_PROBE ?? ''}`); });
                events.push('render');
                return Promise.resolve(ok('line\n'));
            },
            afterAnswer: () => { events.push('housekeeping'); }
        });
        await waitFor(() => fs.existsSync(socketPath));
        const answered = send(socketPath, request({ cwd: dir, env: { ...env, REFRESH_PROBE: 'session' }, input: '' })).then((answer) => {
            events.push('answered');
            return answer;
        });
        expect(await answered).toBe('ok\nline\n');
        await waitFor(() => events.includes('housekeeping'));
        expect(events.filter(event => event !== 'answered')).toEqual(['render', 'refresh in session', 'housekeeping']);
        expect((await askStatus()).staleWidgets).toBe(1);
        await served;
    });

    it('ends the answer before it renders the stale widgets again', async () => {
        const served = serve({
            socketPath,
            entryFile: null,
            idleMs: 300,
            render: () => {
                renderBudget.deferWidgetRefresh(() => {
                    const until = Date.now() + 600;
                    while (Date.now() < until) {
                        // A slow widget, holding the server
                    }
                });
                return Promise.resolve(ok('line\n'));
            }
        });
        await waitFor(() => fs.existsSync(socketPath));
        // A client of its own process, as the slow widget holds this one: it
        // prints the answer and how long its end took to come
        const client = Bun.spawn([process.execPath, '-e', `
            const net = require('node:net');
            const body = Buffer.from(process.env.BODY, 'base64');
            const chunks = [];
            const socket = net.connect(process.env.SOCKET, () => { socket.write(body); });
            const started = Date.now();
            socket.on('data', chunk => chunks.push(chunk));
            socket.on('end', () => { console.log(JSON.stringify({ answer: Buffer.concat(chunks).toString(), ms: Date.now() - started })); });
        `], {
            env: { ...process.env, BODY: request({ cwd: dir, env, input: '' }).toString('base64'), SOCKET: socketPath },
            stdout: 'pipe'
        });
        const { answer, ms } = JSON.parse(await new Response(client.stdout).text()) as { answer: string; ms: number };
        expect(answer).toBe('ok\nline\n');
        expect(ms).toBeLessThan(400);
        await served;
    });

    it('answers, then exits, once its entry has been rebuilt', async () => {
        const entry = path.join(dir, 'ccstatusline.js');
        fs.writeFileSync(entry, 'old');
        const served = serve({ socketPath, entryFile: entry, idleMs: 60_000, render: () => Promise.resolve(ok('line\n')) });
        await waitFor(() => fs.existsSync(socketPath));
        expect(await send(socketPath, request({ cwd: dir, env, input: '' }))).toBe('ok\nline\n');

        const later = new Date(Date.now() + 5000);
        fs.utimesSync(entry, later, later);
        expect(await send(socketPath, request({ cwd: dir, env, input: '' }))).toBe('ok\nline\n');
        await served;
        expect(fs.existsSync(socketPath)).toBe(false);
    });
});

describe('preparePrivateSocketDirectory', () => {
    const onPosix = process.platform === 'win32' ? it.skip : it;
    let dir: string;
    const modeOf = (directory: string) => fs.statSync(directory).mode & 0o777;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccsl-socket-dir-'));
    });

    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });

    onPosix('creates a missing directory for the user alone', () => {
        const socketPath = path.join(dir, 'new', 'x.sock');
        preparePrivateSocketDirectory(socketPath);
        expect(modeOf(path.dirname(socketPath))).toBe(0o700);
    });

    onPosix('turns down an existing directory others can enter, and leaves its mode alone', async () => {
        const socketPath = path.join(dir, 'x.sock');
        for (const mode of [0o755, 0o710, 0o701]) {
            fs.chmodSync(dir, mode);
            expect(() => { preparePrivateSocketDirectory(socketPath); }).toThrow('other users can enter');
            expect(modeOf(dir)).toBe(mode);
        }
        const error = await serve({ socketPath, entryFile: null, render: () => Promise.resolve(ok('x')) }).catch((thrown: unknown) => thrown);
        expect(error).toBeInstanceOf(Error);
        expect(fs.readdirSync(dir)).toEqual([]);
    });

    onPosix('takes an existing directory that only the user can enter', () => {
        fs.chmodSync(dir, 0o700);
        preparePrivateSocketDirectory(path.join(dir, 'x.sock'));
        expect(modeOf(dir)).toBe(0o700);
    });

    onPosix('closes ccstatusline\'s own directory to others', () => {
        const socketPath = path.join(dir, 'server.sock');
        fs.chmodSync(dir, 0o755);
        preparePrivateSocketDirectory(socketPath, socketPath);
        expect(modeOf(dir)).toBe(0o700);
    });
});

describe('getSocketPath', () => {
    it('takes CCSTATUSLINE_SOCKET, else the cache directory', () => {
        expect(getSocketPath({ CCSTATUSLINE_SOCKET: '/run/x.sock' })).toBe('/run/x.sock');
        expect(getSocketPath({})).toBe(path.join(os.homedir(), '.cache', 'ccstatusline', 'render', 'server.sock'));
    });
});
