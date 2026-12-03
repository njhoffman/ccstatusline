import { execFileSync } from 'node:child_process';
import * as os from 'node:os';

import { resolveExecutable } from './executable-path';

export interface SshConnection {
    // The address the connection came from, or null when only SSH_TTY says so
    clientIp: string | null;
    host: string;
    user: string;
}

export interface SshDeps {
    env: NodeJS.ProcessEnv;
    execFileSync: typeof execFileSync;
    hostname: () => string;
    username: () => string;
}

const DEFAULT_DEPS: SshDeps = {
    env: process.env,
    execFileSync,
    hostname: () => os.hostname(),
    username: () => os.userInfo().username
};

const TMUX_TIMEOUT_MS = 1000;

type TmuxLookup = { kind: 'set'; value: string } | { kind: 'removed' } | { kind: 'unknown' };

/**
 * Reads SSH_CONNECTION from the tmux session the pane belongs to. tmux copies it
 * from the attaching client on every attach (it is in update-environment by
 * default), so it says how the session is reached now, while the pane's own
 * environment keeps whatever the shell started with.
 */
function readTmuxSshConnection(deps: SshDeps): TmuxLookup {
    const args = ['show-environment'];
    const pane = deps.env.TMUX_PANE;
    if (pane) {
        args.push('-t', pane);
    }
    args.push('SSH_CONNECTION');

    let output: string;
    try {
        output = deps.execFileSync(resolveExecutable('tmux'), args, {
            encoding: 'utf-8',
            stdio: ['ignore', 'pipe', 'ignore'],
            timeout: TMUX_TIMEOUT_MS
        });
    } catch {
        // No tmux binary, a dead server, or "unknown variable": the session
        // carries no value, so the pane's environment is all there is.
        return { kind: 'unknown' };
    }

    const line = output.trim();
    if (line === '-SSH_CONNECTION') {
        return { kind: 'removed' };
    }
    const prefix = 'SSH_CONNECTION=';
    if (line.startsWith(prefix)) {
        const value = line.slice(prefix.length).trim();
        return value.length > 0 ? { kind: 'set', value } : { kind: 'removed' };
    }
    return { kind: 'unknown' };
}

function firstField(value: string | undefined): string | null {
    const field = value?.trim().split(/\s+/)[0];
    return field && field.length > 0 ? field : null;
}

function shortHostname(hostname: string): string {
    const short = hostname.split('.')[0];
    return short && short.length > 0 ? short : hostname;
}

/**
 * Whether this session is reached over SSH, and from where. Inside tmux the
 * session's SSH_CONNECTION wins over the pane's; outside tmux, or when tmux has
 * no value, SSH_CONNECTION, SSH_CLIENT and SSH_TTY of the process decide.
 * Returns null for a local session.
 */
export function getSshConnection(deps: Partial<SshDeps> = {}): SshConnection | null {
    const resolved: SshDeps = { ...DEFAULT_DEPS, ...deps };
    const env = resolved.env;

    let clientIp: string | null = null;
    let viaSsh = false;

    const tmux = env.TMUX ? readTmuxSshConnection(resolved) : { kind: 'unknown' as const };
    if (tmux.kind === 'set') {
        viaSsh = true;
        clientIp = firstField(tmux.value);
    } else if (tmux.kind === 'unknown') {
        const connection = env.SSH_CONNECTION ?? env.SSH_CLIENT;
        if (connection && connection.trim().length > 0) {
            viaSsh = true;
            clientIp = firstField(connection);
        } else if (env.SSH_TTY && env.SSH_TTY.length > 0) {
            viaSsh = true;
        }
    }

    if (!viaSsh) {
        return null;
    }

    let user: string;
    try {
        user = resolved.username();
    } catch {
        user = env.USER ?? env.LOGNAME ?? '';
    }

    return {
        clientIp,
        host: shortHostname(resolved.hostname()),
        user
    };
}
