import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';

import type { PipedResult } from '../piped';

import { initConfigPath } from './config';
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

export const SERVE_FLAG = '--serve';
export const SOCKET_ENV = 'CCSTATUSLINE_SOCKET';
export const PROTOCOL = 'ccstatusline-render 1';
export const CLIENT_PID_ENV = 'CCSTATUSLINE_CLIENT_PID';
const IDLE_MS = 10 * 60 * 1000;
const MAX_REQUEST_BYTES = 16 * 1024 * 1024;
// A client that connects and never finishes its request
const REQUEST_TIMEOUT_MS = 10 * 1000;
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
    try {
        if (Date.now() - fs.statSync(lockPath).mtimeMs > START_LOCK_STALE_MS) {
            fs.rmSync(lockPath, { recursive: true, force: true });
            fs.mkdirSync(lockPath);
            return true;
        }
    } catch {
        // Another server took it over first
    }
    return false;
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
}

function parsePid(value: string | undefined): number | null {
    if (value === undefined || !/^[1-9]\d*$/.test(value)) {
        return null;
    }
    const pid = Number(value);
    return Number.isSafeInteger(pid) ? pid : null;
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
    Reflect.deleteProperty(env, CLIENT_PID_ENV);
    return { cwd, configPath: configPath === '' ? null : configPath, env, input: fields[envEnd + 1] ?? '', clientPid };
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
                queue = queue.then(async () => {
                    // A client that gave up waiting (behind a slow draw) drew on its
                    // own. Under Bun its socket is destroyed by then; under Node,
                    // with half-open allowed, its close only ends the readable side.
                    // The clients never close their side while they wait, so an
                    // ended side means the client has gone. Destroy ours too: a
                    // half-open connection left behind (as a probe for a running
                    // server leaves) holds close() until it times out.
                    if (connection.destroyed || connection.readableEnded) {
                        connection.destroy();
                        return;
                    }
                    connection.end(await answerRequest(request, render));
                    if (request) {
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
                });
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
                // The status JSON's closing NUL: the request is complete
                const request = chunk.at(-1) === 0 ? parseRequest(Buffer.concat(chunks)) : null;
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
            idleTimer = setTimeout(close, idleMs);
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
