import * as os from 'node:os';

import {
    makeCachedTmuxQuery,
    type TmuxQuery
} from './tmux-cache';

export interface SshConnection {
    // The address the connection came from, or null when only SSH_TTY says so
    clientIp: string | null;
    host: string;
    user: string;
}

export interface SshDeps {
    env: NodeJS.ProcessEnv;
    // Asks tmux, kept a few seconds by default (src/utils/tmux-cache.ts)
    tmux: TmuxQuery;
    hostname: () => string;
    username: () => string;
}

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

    const output = deps.tmux(args);
    if (output === null) {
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
    const env = deps.env ?? process.env;
    const resolved: SshDeps = {
        env,
        tmux: deps.tmux ?? makeCachedTmuxQuery({ env }),
        hostname: deps.hostname ?? (() => os.hostname()),
        username: deps.username ?? (() => os.userInfo().username)
    };

    let clientIp: string | null = null;
    let viaSsh = false;

    const tmux = env.TMUX ? readTmuxSshConnection(resolved) : { kind: 'unknown' as const };
    if (tmux.kind === 'set') {
        viaSsh = true;
        clientIp = firstField(tmux.value);
    } else if (tmux.kind === 'unknown') {
        // An exported but empty SSH_CONNECTION says nothing, so SSH_CLIENT decides
        const connection = env.SSH_CONNECTION?.trim() ? env.SSH_CONNECTION : env.SSH_CLIENT;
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
