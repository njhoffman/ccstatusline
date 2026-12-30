import { spawn } from 'node:child_process';

// Usage and profile refreshes the status line hands off, so a slow usage API
// never holds a draw (usage-fetch.ts decides when, and what the operands
// are). Each runs in a detached ccstatusline process started with an internal
// switch, as the pull request cache's refresh does (git-review-cache.ts). The
// child inherits process.env, which the render server sets to the client's
// for each request, so it finds the same HOME, Claude config and proxy as the
// draw that started it.

export const USAGE_REFRESH_FLAG = '--internal-refresh-usage-cache';

export interface UsageRefreshDeps {
    getExecPath: () => string;
    getScriptPath: () => string | undefined;
    spawn: typeof spawn;
}

const DEFAULT_USAGE_REFRESH_DEPS: UsageRefreshDeps = {
    getExecPath: () => process.execPath,
    getScriptPath: () => process.argv[1],
    spawn
};

/** Starts the refresh in a detached process; false when it could not be started. */
export function startUsageRefresh(operands: string[], deps: UsageRefreshDeps = DEFAULT_USAGE_REFRESH_DEPS): boolean {
    const scriptPath = deps.getScriptPath();
    if (!scriptPath) {
        return false;
    }
    try {
        const child = deps.spawn(deps.getExecPath(), [scriptPath, USAGE_REFRESH_FLAG, ...operands], {
            detached: true,
            stdio: 'ignore',
            windowsHide: true
        });
        // A start that fails later (a missing executable) is reported here;
        // its lock or lease runs out and a later draw tries again
        child.on('error', () => { /* nothing to clean up */ });
        child.unref();
        return true;
    } catch {
        return false;
    }
}
