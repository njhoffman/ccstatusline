import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import type { TmuxRunner } from './test-progress';

// claude-tasks (~/.shell) shows what runs in every Claude Code session in one
// notification. A session's status there comes, first match wins, from
// CLAUDE_NOTIFY in its environment, then the @claude_notify tmux option as tmux
// resolves it for its pane; anything else is all.
export const NOTIFY_STATUSES = ['off', 'tests', 'all'] as const;
export type NotifyStatus = typeof NOTIFY_STATUSES[number];
export const NOTIFY_STATUS_OPTION = '@claude_notify';

function parseNotifyStatus(value: string | undefined | null): NotifyStatus | null {
    return NOTIFY_STATUSES.find(status => status === value) ?? null;
}

/** The notification status of a pane; null when tmux can't be asked. */
export function resolveNotifyStatus(pane: string, env: NodeJS.ProcessEnv, tmux: TmuxRunner): NotifyStatus | null {
    const fromEnvironment = parseNotifyStatus(env.CLAUDE_NOTIFY);
    if (fromEnvironment) {
        return fromEnvironment;
    }
    const value = tmux(['display-message', '-p', '-t', pane, `#{${NOTIFY_STATUS_OPTION}}`]);
    return value === null ? null : parseNotifyStatus(value) ?? 'all';
}

export interface TaskCounts {
    // Background shells, Monitors and agents running now, test runs left out
    running: number;
    ended: number;
}

function isAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'EPERM';
    }
}

/**
 * A session's task counts, which claude-tasks keeps in a file while tasks run
 * and leaves there after; null for a session that had none. The running count
 * only holds while the process that keeps it is there.
 */
export function readTaskCounts(sessionId: string, env: NodeJS.ProcessEnv = process.env, alive = isAlive): TaskCounts | null {
    if (!/^[\w-]+$/.test(sessionId)) {
        return null;
    }
    const base = env.XDG_RUNTIME_DIR ?? `/tmp/claude-${os.userInfo().uid}`;
    try {
        const kept = JSON.parse(fs.readFileSync(path.join(base, 'claude', `tasks-${sessionId}.json`), 'utf8')) as Record<string, unknown> | null;
        const { running, ended, pid } = kept ?? {};
        if (typeof running !== 'number' || typeof ended !== 'number') {
            return null;
        }
        return { running: typeof pid === 'number' && alive(pid) ? running : 0, ended };
    } catch {
        return null;
    }
}
