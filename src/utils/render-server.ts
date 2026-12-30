import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { performance } from 'node:perf_hooks';

import type { PipedResult } from '../piped';

import { initConfigPath } from './config';
import {
    enableWidgetTimes,
    getWidgetTimeStats,
    runDeferredRefreshes,
    setRenderDeadline
} from './render-budget';
import { resetRunState } from './run-state';
import { setTerminalProbeStartPid } from './terminal';

// The render server: one long-lived process per user that renders status
// lines for ccstatusline-client, so a draw costs a small client instead
// of starting Node. It listens on a Unix socket in a directory only the user
// can enter, and renders one request at a time, because a render reads process.env and the
// working directory, which it sets to the client's for each request. It exits
// after ten idle minutes, and after answering a request once dist/ has been
// rebuilt; the client then draws on its own and starts a new one.
//
// A request is NUL-terminated fields: the protocol line, the working
// directory, the --config path (empty for none), the environment as KEY=VALUE
// entries ended by an empty one, then the status JSON, ended by a NUL too
// (JSON holds none), so the request is complete without the client closing
// its side. The answer is "ok\n" and the status line, or "fail\n" when the
// client should render on its own (it then shows any error itself); the
// server closes the connection after it.
//
// The client adds CCSTATUSLINE_CLIENT_PID=<its pid> to the environment it
// sends. The server takes it out again and looks for the client's terminal
// from that process, where a process of its own would look from itself: the
// server, started with no terminal, has none above it. A request without it
// (an older client) is drawn without, and an older server leaves the variable
// in the render's environment, where nothing reads it.
//
// It adds CCSTATUSLINE_CLIENT_DEADLINE=<epoch milliseconds> the same way: when
// it stops waiting and draws on its own. The server takes it out too, skips a
// request whose deadline has passed by the time its turn comes (answering
// "fail\n" to a client still there), and gives a render that is short of time
// its slow widgets' last outputs (render-budget.ts). Without it a request has
// no deadline; an older server leaves it in the environment, unread.
//
// A connection whose first field is the status protocol line asks for the
// server's statistics instead (ccstatusline --serve-status): the answer is
// "ok\n" and a JSON ServerStatus, at once, without waiting for the queue.

export const SERVE_FLAG = '--serve';
export const SOCKET_ENV = 'CCSTATUSLINE_SOCKET';
export const PROTOCOL = 'ccstatusline-render 1';
export const CLIENT_PID_ENV = 'CCSTATUSLINE_CLIENT_PID';
export const CLIENT_DEADLINE_ENV = 'CCSTATUSLINE_CLIENT_DEADLINE';
export const STATUS_PROTOCOL = 'ccstatusline-status 1';
// Recent renders the mean and p95 are taken over
const RENDER_SAMPLES = 200;
// Widget types the status lists
const SLOWEST_WIDGETS = 5;
const IDLE_MS = 10 * 60 * 1000;
const MAX_REQUEST_BYTES = 16 * 1024 * 1024;
// A client that connects and never finishes its request
const REQUEST_TIMEOUT_MS = 10 * 1000;
// Longest the server waits for an answer to go out before its housekeeping
const ANSWER_FLUSH_MS = 1000;
// A start lock older than this was left by a server that died while starting
const START_LOCK_STALE_MS = 10 * 1000;

/**
 * Lets one server at a time check for a stale socket and bind: two first
 * draws starting servers together could otherwise both find the file stale,
 * and the later one remove the socket the earlier one had just bound.
 */
function takeStartLock(lockPath: string): boolean {
    try {
        fs.mkdirSync(lockPath);
        return true;
    } catch {
        // Held, or left behind
    }
    // Taken over by renaming it away first: of two servers that find it left
    // behind, only one can rename it, so the other can't remove the lock the
    // first has just made
    const aside = `${lockPath}.stale-${process.pid}-${Date.now()}`;
    try {
        if (Date.now() - fs.statSync(lockPath).mtimeMs <= START_LOCK_STALE_MS) {
            return false;
        }
        fs.renameSync(lockPath, aside);
    } catch {
        // Another server took it over first
        return false;
    }
    try {
        // Renamed between the look and the rename: a fresh lock, put it back
        if (Date.now() - fs.statSync(aside).mtimeMs <= START_LOCK_STALE_MS) {
            fs.renameSync(aside, lockPath);
            return false;
        }
        fs.rmSync(aside, { recursive: true, force: true });
        fs.mkdirSync(lockPath);
        return true;
    } catch {
        return false;
    }
}

function getDefaultSocketPath(): string {
    return path.join(os.homedir(), '.cache', 'ccstatusline', 'render', 'server.sock');
}

export function getSocketPath(env: NodeJS.ProcessEnv = process.env): string {
    const configured = env[SOCKET_ENV];
    return configured !== undefined && configured !== '' ? configured : getDefaultSocketPath();
}

/**
 * Makes sure only the user can enter the socket's directory: a socket's own mode
 * is not honored everywhere. ccstatusline's own directory, or one created here, is
 * made so. Any other existing one (the home directory, /tmp) keeps its mode, and
 * is turned down when others can enter it.
 */
export function preparePrivateSocketDirectory(socketPath: string, ownSocketPath = getDefaultSocketPath()): void {
    const directory = path.dirname(socketPath);
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    if (socketPath === ownSocketPath) {
        fs.chmodSync(directory, 0o700);
        return;
    }

    const { mode, uid } = fs.statSync(directory);
    const othersCanEnter = (mode & 0o011) !== 0;
    if (othersCanEnter || (process.getuid && uid !== process.getuid())) {
        throw new Error(`The render server will not listen in ${directory}, which other users can enter. Point ${SOCKET_ENV} at a socket in a directory of your own with mode 700.`);
    }
}

export interface RenderRequest {
    cwd: string;
    configPath: string | null;
    env: Record<string, string>;
    input: string;
    // The client's process, which a render looks for its terminal from
    clientPid: number | null;
    // When the client stops waiting, in epoch milliseconds
    deadline: number | null;
}

function parsePid(value: string | undefined): number | null {
    if (value === undefined || !/^[1-9]\d*$/.test(value)) {
        return null;
    }
    const pid = Number(value);
    return Number.isSafeInteger(pid) ? pid : null;
}

function parseDeadline(value: string | undefined): number | null {
    if (value === undefined || !/^[1-9]\d{0,15}$/.test(value)) {
        return null;
    }
    return Number(value);
}

/** The request, or null when it isn't one or isn't all there yet. */
export function parseRequest(buffer: Buffer): RenderRequest | null {
    if (buffer.at(-1) !== 0) {
        return null;
    }
    // One decode and split: an environment is hundreds of entries
    const fields = buffer.toString('utf8').split('\0');
    const [protocol, cwd, configPath] = fields;
    // The empty entry that ends the environment, then the status JSON and what
    // follows its NUL, which is nothing
    const envEnd = fields.indexOf('', 3);
    if (protocol !== PROTOCOL || !cwd || configPath === undefined || envEnd === -1 || fields.length !== envEnd + 3) {
        return null;
    }

    const env: Record<string, string> = {};
    for (const entry of fields.slice(3, envEnd)) {
        const equals = entry.indexOf('=');
        if (equals > 0) {
            env[entry.slice(0, equals)] = entry.slice(equals + 1);
        }
    }
    const clientPid = parsePid(env[CLIENT_PID_ENV]);
    const deadline = parseDeadline(env[CLIENT_DEADLINE_ENV]);
    Reflect.deleteProperty(env, CLIENT_PID_ENV);
    Reflect.deleteProperty(env, CLIENT_DEADLINE_ENV);
    return { cwd, configPath: configPath === '' ? null : configPath, env, input: fields[envEnd + 1] ?? '', clientPid, deadline };
}

/** Whether the buffer is a whole status request. */
export function isStatusRequest(buffer: Buffer): boolean {
    return buffer.toString('utf8') === `${STATUS_PROTOCOL}\0`;
}

/** What --serve-status shows: the server's statistics since it started. */
export interface ServerStatus {
    pid: number;
    startedAt: number;
    uptimeMs: number;
    renders: number;
    // Over the last RENDER_SAMPLES renders
    renderMeanMs: number | null;
    renderP95Ms: number | null;
    renderSamples: number;
    // Requests skipped: the client had gone or its deadline had passed
    abandoned: number;
    // Answers written after the client's deadline
    clientTimeouts: number;
    // Slow widgets shown from their last output because time was short
    staleWidgets: number;
    // Requests waiting behind the one being rendered
    queueDepth: number;
    slowestWidgets: { type: string; meanMs: number; samples: number }[];
}

function percentile(values: number[], fraction: number): number | null {
    if (values.length === 0) {
        return null;
    }
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1)] ?? null;
}

export type Render = (input: string) => Promise<PipedResult>;

// What process.env holds, once a request has set it. Remembered because reading
// it back costs about as much as writing it: each variable is a system library
// call that looks through them all. So nothing a render runs may write to it.
let currentEnvironment: Record<string, string | undefined> | null = null;

/**
 * Makes process.env hold these variables and no others, writing only what
 * differs: a few variables between one session's draw and another's.
 */
export function replaceEnvironment(env: Record<string, string | undefined>): void {
    const current = currentEnvironment ?? { ...process.env };
    // Until this one is in place, in case that fails partway
    currentEnvironment = null;
    for (const key of Object.keys(current)) {
        if (!Object.hasOwn(env, key)) {
            Reflect.deleteProperty(process.env, key);
        }
    }
    for (const [key, value] of Object.entries(env)) {
        if (value !== undefined && current[key] !== value) {
            process.env[key] = value;
        }
    }
    currentEnvironment = { ...env };
}

/** Renders one request as a new process would, in the client's environment and directory. */
export async function answerRequest(request: RenderRequest | null, render: Render): Promise<string> {
    if (!request) {
        return 'fail\n';
    }
    try {
        replaceEnvironment(request.env);
        process.chdir(request.cwd);
        initConfigPath(request.configPath ?? undefined);
        resetRunState();
        setTerminalProbeStartPid(request.clientPid);
        setRenderDeadline(request.deadline);
        const result = await render(request.input);
        return result.code === 0 ? `ok\n${result.stdout}` : 'fail\n';
    } catch {
        return 'fail\n';
    }
}

function isAnswering(socketPath: string): Promise<boolean> {
    return new Promise((resolve) => {
        const probe = net.connect(socketPath);
        probe.once('connect', () => {
            probe.destroy();
            resolve(true);
        });
        probe.once('error', () => { resolve(false); });
    });
}

function modifiedAt(file: string): number | null {
    try {
        return fs.statSync(file).mtimeMs;
    } catch {
        return null;
    }
}

export interface ServeOptions {
    socketPath: string;
    render: Render;
    // The built entry: once it changes, the server answers and exits
    entryFile: string | null;
    idleMs?: number;
    // Housekeeping run after each answer, in that request's environment
    afterAnswer?: () => void;
}

/**
 * Serves until idle or rebuilt; resolves at once when another server already answers,
 * and rejects when other users can enter the socket's directory.
 */
export async function serve({ socketPath, render, entryFile, idleMs = IDLE_MS, afterAnswer }: ServeOptions): Promise<void> {
    preparePrivateSocketDirectory(socketPath);
    // Another server is starting: the next draw uses that one
    const startLock = `${socketPath}.starting`;
    if (!takeStartLock(startLock)) {
        return;
    }
    const releaseStartLock = () => { fs.rmSync(startLock, { recursive: true, force: true }); };
    if (fs.existsSync(socketPath)) {
        if (await isAnswering(socketPath)) {
            releaseStartLock();
            return;
        }
        fs.rmSync(socketPath, { force: true });
    }

    const entryModifiedAt = entryFile ? modifiedAt(entryFile) : null;
    let queue: Promise<unknown> = Promise.resolve();
    let idleTimer: NodeJS.Timeout | null = null;
    let socketInode: number | null = null;

    return new Promise((resolve) => {
        // Statistics for --serve-status, for this server's life
        const startedAt = Date.now();
        const renderTimes: number[] = [];
        let renders = 0;
        let abandoned = 0;
        let clientTimeouts = 0;
        let staleWidgets = 0;
        // Requests queued and not yet answered, the one rendering included
        let pending = 0;
        let rendering = false;
        enableWidgetTimes();

        const status = (): ServerStatus => {
            const now = Date.now();
            return {
                pid: process.pid,
                startedAt,
                uptimeMs: now - startedAt,
                renders,
                renderMeanMs: renderTimes.length > 0 ? renderTimes.reduce((sum, ms) => sum + ms, 0) / renderTimes.length : null,
                renderP95Ms: percentile(renderTimes, 0.95),
                renderSamples: renderTimes.length,
                abandoned,
                clientTimeouts,
                staleWidgets,
                queueDepth: Math.max(0, pending - (rendering ? 1 : 0)),
                slowestWidgets: getWidgetTimeStats().slice(0, SLOWEST_WIDGETS)
            };
        };

        // Renders the request, unless its client has gone or stopped waiting
        const serveRequest = async (connection: net.Socket, request: RenderRequest | null): Promise<void> => {
            // A client that gave up waiting (behind a slow draw) drew on its
            // own. Under Bun its socket is destroyed by then; under Node,
            // with half-open allowed, its close only ends the readable side.
            // The clients never close their side while they wait, so an
            // ended side means the client has gone. Destroy ours too: a
            // half-open connection left behind (as a probe for a running
            // server leaves) holds close() until it times out.
            if (connection.destroyed || connection.readableEnded) {
                // A connection that sent no request (another server's probe) is no draw
                if (request) {
                    abandoned++;
                }
                connection.destroy();
                return;
            }
            // A client past its deadline draws on its own, or is about to
            if (request && request.deadline !== null && Date.now() >= request.deadline) {
                abandoned++;
                connection.end('fail\n');
                return;
            }
            const started = performance.now();
            rendering = true;
            let answer: string;
            try {
                answer = await answerRequest(request, render);
            } finally {
                rendering = false;
            }
            if (request) {
                renders++;
                renderTimes.push(performance.now() - started);
                if (renderTimes.length > RENDER_SAMPLES) {
                    renderTimes.shift();
                }
                if (request.deadline !== null && Date.now() > request.deadline) {
                    clientTimeouts++;
                }
            }
            // Wait until the answer is sent whole, its end included: the client
            // reads to the end, so the work below would otherwise hold it
            await new Promise<void>((resolve) => {
                const done = () => {
                    clearTimeout(stuck);
                    resolve();
                };
                const stuck = setTimeout(done, ANSWER_FLUSH_MS);
                connection.once('close', done);
                connection.end(answer, done);
            });
            if (request) {
                // Slow widgets shown from their last output render now, for the next draw
                staleWidgets += runDeferredRefreshes();
                try {
                    afterAnswer?.();
                } catch {
                    // Housekeeping never stops the server
                }
            }
            restartIdleTimer();
            if (entryFile && modifiedAt(entryFile) !== entryModifiedAt) {
                close();
            }
        };

        // Half-open allowed, so the server decides when a connection ends. A
        // client must keep its side open until the answer: one that closes it
        // is taken as gone, and its queued request is skipped (see answer)
        const server = net.createServer({ allowHalfOpen: true }, (connection) => {
            const chunks: Buffer[] = [];
            let size = 0;
            let answered = false;
            const answer = (request: RenderRequest | null) => {
                if (answered) {
                    return;
                }
                answered = true;
                pending++;
                queue = queue.then(() => serveRequest(connection, request)).catch(() => undefined).finally(() => { pending--; });
            };
            connection.setTimeout(REQUEST_TIMEOUT_MS, () => connection.destroy());
            connection.on('error', () => connection.destroy());
            connection.on('data', (chunk: Buffer) => {
                size += chunk.length;
                if (size > MAX_REQUEST_BYTES) {
                    connection.destroy();
                    return;
                }
                chunks.push(chunk);
                if (chunk.at(-1) !== 0) {
                    return;
                }
                const buffer = Buffer.concat(chunks);
                // Statistics: answered at once, ahead of the queue
                if (!answered && isStatusRequest(buffer)) {
                    answered = true;
                    connection.end(`ok\n${JSON.stringify(status())}`);
                    return;
                }
                // The status JSON's closing NUL: the request is complete
                const request = parseRequest(buffer);
                if (request) {
                    answer(request);
                }
            });
            connection.on('end', () => { answer(null); });
        });

        const close = () => {
            if (idleTimer) {
                clearTimeout(idleTimer);
            }
            server.close(() => {
                // Leave a socket that a newer server has bound since alone
                try {
                    if (socketInode === null || fs.statSync(socketPath).ino === socketInode) {
                        fs.rmSync(socketPath, { force: true });
                    }
                } catch {
                    // Already gone
                }
                resolve();
            });
        };

        const restartIdleTimer = () => {
            if (idleTimer) {
                clearTimeout(idleTimer);
            }
            // A request that came in as the time ran out is answered first
            idleTimer = setTimeout(() => {
                if (pending > 0) {
                    restartIdleTimer();
                } else {
                    close();
                }
            }, idleMs);
        };

        // Another server bound the socket first
        server.once('error', () => {
            releaseStartLock();
            resolve();
        });
        server.listen(socketPath, () => {
            try {
                socketInode = fs.statSync(socketPath).ino;
            } catch {
                // Not on disk yet (Bun); close() then removes whatever is there
            }
            releaseStartLock();
            restartIdleTimer();
        });
    });
}
