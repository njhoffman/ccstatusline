import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';

import type { PipedResult } from '../piped';

import { initConfigPath } from './config';
import { resetRunState } from './run-state';

// The render server: one long-lived process per user that renders status
// lines for ccstatusline-client, so a draw costs a small shell script instead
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

export const SERVE_FLAG = '--serve';
export const SOCKET_ENV = 'CCSTATUSLINE_SOCKET';
export const PROTOCOL = 'ccstatusline-render 1';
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
}

export function parseRequest(buffer: Buffer): RenderRequest | null {
    let offset = 0;
    const next = (): string | null => {
        const end = buffer.indexOf(0, offset);
        if (end === -1) {
            return null;
        }
        const value = buffer.toString('utf8', offset, end);
        offset = end + 1;
        return value;
    };

    if (next() !== PROTOCOL) {
        return null;
    }
    const cwd = next();
    const configPath = next();
    if (cwd === null || cwd === '' || configPath === null) {
        return null;
    }
    const env: Record<string, string> = {};
    for (;;) {
        const entry = next();
        if (entry === null) {
            return null;
        }
        if (entry === '') {
            break;
        }
        const equals = entry.indexOf('=');
        if (equals > 0) {
            env[entry.slice(0, equals)] = entry.slice(equals + 1);
        }
    }
    const input = next();
    if (input === null || offset !== buffer.length) {
        return null;
    }
    return { cwd, configPath: configPath === '' ? null : configPath, env, input };
}

export type Render = (input: string) => Promise<PipedResult>;

function replaceEnvironment(env: Record<string, string>): void {
    for (const key of Object.keys(process.env)) {
        Reflect.deleteProperty(process.env, key);
    }
    Object.assign(process.env, env);
}

/** Renders one request as a new process would, in the client's environment and directory. */
export async function answerRequest(buffer: Buffer, render: Render): Promise<string> {
    const request = parseRequest(buffer);
    if (!request) {
        return 'fail\n';
    }
    try {
        replaceEnvironment(request.env);
        process.chdir(request.cwd);
        initConfigPath(request.configPath ?? undefined);
        resetRunState();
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
}

/**
 * Serves until idle or rebuilt; resolves at once when another server already answers,
 * and rejects when other users can enter the socket's directory.
 */
export async function serve({ socketPath, render, entryFile, idleMs = IDLE_MS }: ServeOptions): Promise<void> {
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
        // Half-open allowed, for a client that closes its side once its request is sent
        const server = net.createServer({ allowHalfOpen: true }, (connection) => {
            const chunks: Buffer[] = [];
            let size = 0;
            let answered = false;
            const answer = () => {
                if (answered) {
                    return;
                }
                answered = true;
                queue = queue.then(async () => {
                    // A client that gave up waiting (behind a slow draw) drew on its own
                    if (connection.destroyed) {
                        return;
                    }
                    connection.end(await answerRequest(Buffer.concat(chunks), render));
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
                if (chunk.at(-1) === 0 && parseRequest(Buffer.concat(chunks))) {
                    answer();
                }
            });
            connection.on('end', answer);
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
