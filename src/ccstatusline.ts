#!/usr/bin/env node
import {
    splitValueSwitches,
    wantsCli
} from './cli/wants';
import { runPiped } from './piped';
import { maybePruneCaches } from './utils/cache-prune';
import {
    initConfigPath,
    loadSettings,
    saveSettings
} from './utils/config';
import {
    GIT_REVIEW_REFRESH_FLAG,
    refreshGitReviewCacheFromCli
} from './utils/git-review-cache';
import { handleHookInput } from './utils/hook-handler';
import {
    markPhase,
    startProfile,
    writeProfile
} from './utils/profile';
import {
    SERVE_FLAG,
    getSocketPath,
    serve
} from './utils/render-server';
import { readStdin } from './utils/stdin';
import { getPackageVersion } from './utils/terminal';
import {
    TEST_VIEW_FLAG,
    runTestViewCommand
} from './utils/test-view';
import { USAGE_REFRESH_FLAG } from './utils/usage-refresh';
import { ensureWindowsUtf8CodePage } from './utils/windows-code-page';

// Captured before --config is parsed out of process.argv, so the dev reload
// supervisor can relaunch with exactly the arguments it was started with
const LAUNCH_ARGS = process.argv.slice(2);

function parseConfigArg(): string | undefined {
    const idx = process.argv.indexOf('--config');
    if (idx === -1)
        return undefined;
    const configPath = process.argv[idx + 1];
    if (!configPath || configPath.startsWith('--')) {
        console.error('--config requires a file path argument');
        process.exit(1);
    }
    process.argv.splice(idx, 2);
    return configPath;
}

async function handleHook(): Promise<void> {
    const input = await readStdin();
    handleHookInput(input);
}

function handleGitReviewRefresh(): boolean {
    const flagIndex = process.argv.indexOf(GIT_REVIEW_REFRESH_FLAG);
    if (flagIndex === -1) {
        return false;
    }

    const cwd = process.argv[flagIndex + 1];
    const mode = process.argv[flagIndex + 2];
    const lockPath = process.argv[flagIndex + 3];
    if (!cwd || (mode !== 'metadata' && mode !== 'checks') || !lockPath) {
        return true;
    }

    refreshGitReviewCacheFromCli(cwd, { includeChecks: mode === 'checks' }, lockPath);
    return true;
}

async function handleUsageRefresh(): Promise<boolean> {
    const flagIndex = process.argv.indexOf(USAGE_REFRESH_FLAG);
    if (flagIndex === -1) {
        return false;
    }

    const { runUsageRefresh } = await import('./utils/usage-fetch');
    try {
        await runUsageRefresh(process.argv.slice(flagIndex + 1));
    } catch {
        // Its lock or lease runs out, and a later draw tries again
    }
    return true;
}

async function main() {
    startProfile();
    // Detached cache refreshes re-enter this executable without reading stdin
    // or loading user settings. This mode intentionally emits no output.
    if (handleGitReviewRefresh()) {
        return;
    }
    if (await handleUsageRefresh()) {
        // A proxy agent's sockets must not keep it running
        process.exit(0);
    }

    // --help and the commands (help, completion, manpage); bin.ts sends them
    // there before importing this module, this is for running it directly
    if (wantsCli(process.argv.slice(2))) {
        const { runCliProcess } = await import('./cli/main');
        process.exitCode = await runCliProcess(process.argv.slice(2));
        return;
    }

    // --config=FILE and --test-view=VIEW as two arguments each
    process.argv.splice(2, process.argv.length, ...splitValueSwitches(process.argv.slice(2)));

    // Print version and exit (#461). Standard CLI behavior, runs before any other mode.
    if (process.argv.includes('--version')) {
        console.log(getPackageVersion());
        process.exit(0);
    }

    // The running render server's statistics (see utils/render-server-status.ts)
    if (process.argv.includes('--serve-status')) {
        const { runServeStatus } = await import('./utils/render-server-status');
        process.exit(await runServeStatus(getSocketPath(), process.argv.includes('--json')));
    }

    // The render server ccstatusline-client talks to (see utils/render-server.ts)
    if (process.argv.includes(SERVE_FLAG)) {
        try {
            await serve({ socketPath: getSocketPath(), render: runPiped, entryFile: process.argv[1] ?? null, afterAnswer: maybePruneCaches });
        } catch (error) {
            console.error(error instanceof Error ? error.message : String(error));
            process.exit(1);
        }
        process.exit(0);
    }

    // Show or set the test-progress pane mode for this tmux pane
    const testViewIndex = process.argv.indexOf(TEST_VIEW_FLAG);
    if (testViewIndex !== -1) {
        const result = runTestViewCommand(process.argv.slice(testViewIndex + 1));
        (result.ok ? console.log : console.error)(result.message);
        process.exit(result.ok ? 0 : 1);
    }

    // Parse --config before anything else
    initConfigPath(parseConfigArg());

    // Handle --hook mode (cross-platform hook handler for widgets)
    if (process.argv.includes('--hook')) {
        await handleHook();
        return;
    }

    // Check if we're in a piped/non-TTY environment first
    if (!process.stdin.isTTY) {
        ensureWindowsUtf8CodePage();

        // We're receiving piped input
        const input = await readStdin();
        markPhase('stdin');
        const result = await runPiped(input ?? '');
        process.stdout.write(result.stdout);
        process.stderr.write(result.stderr);
        if (result.code !== 0) {
            process.exit(result.code);
        }
        writeProfile();
        // Once the line is out, so it never waits for this
        maybePruneCaches();
    } else {
        // Interactive mode - run TUI
        // With CCSTATUSLINE_DEV_RELOAD=1 this process only supervises: it runs
        // the TUI in child processes and restarts one whenever ctrl+r asks
        if (process.env.CCSTATUSLINE_DEV_RELOAD === '1') {
            const { getDevReloadMode, superviseDevReload } = await import('./utils/dev-reload');
            if (getDevReloadMode(process.env) === 'supervisor') {
                process.exit(await superviseDevReload(LAUNCH_ARGS));
            }
        }

        // Remove updatemessage before running TUI
        const settings = await loadSettings();
        if (settings.updatemessage) {
            const { updatemessage, ...newSettings } = settings;
            await saveSettings(newSettings);
        }
        // Imported lazily: the TUI pulls in ink/React/yoga-layout, which the
        // status line render path never touches. Claude Code re-runs this
        // binary every couple of seconds, so keeping that graph off the
        // render path is worth the dynamic import here.
        const { runTUI } = await import('./tui');
        runTUI();
    }
}

void main();
