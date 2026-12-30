import * as fs from 'node:fs';
import * as path from 'node:path';
import {
    afterEach,
    describe,
    expect,
    it,
    vi
} from 'vitest';

import * as styledBar from '../../widgets/shared/styled-bar';
import * as executablePath from '../executable-path';
import * as git from '../git';
import { resetRunState } from '../run-state';
import * as terminal from '../terminal';
import * as usageFetch from '../usage-fetch';

// The render server renders for many sessions in one process, so state a
// module keeps across renders must be reset before each one (resetRunState)
// or be safe to share. Every piece of module state is listed here; a new one
// fails this test until it is sorted into one list or the other.

const SRC = path.join(import.meta.dir, '..', '..');

const RESET_EACH_RENDER: Record<string, string> = {
    'widgets/shared/styled-bar.ts ticksThisRun': 'counts this render\'s bar draws',
    'utils/executable-path.ts resolvedExecutables': 'depends on PATH',
    'utils/git.ts filterOverrideCache': 'no expiry; a filter driver added since must not run',
    'utils/git.ts refsFingerprintCache': 'refs changed since the last render must show',
    'utils/terminal.ts hasProbed': 'the probed terminal is the session\'s',
    'utils/terminal.ts cachedWidth': 'the probed terminal is the session\'s',
    'utils/terminal.ts probeStartPid': 'the client a request came from (set after the reset)',
    'utils/usage-fetch.ts cachedUsageData': 'not keyed by login',
    'utils/usage-fetch.ts usageCacheTime': 'with cachedUsageData',
    'utils/usage-fetch.ts usageErrorCacheMaxAge': 'with cachedUsageData',
    'utils/usage-fetch.ts usageFetchedAtMs': 'with cachedUsageData',
    'utils/usage-fetch.ts lastUsageAccountKey': 'the login of the last fetch',
    'utils/usage-fetch.ts lastUsageCredentials': 'the login of the last fetch'
};

const SAFE_TO_SHARE: Record<string, string> = {
    'utils/ansi.ts clusterWidthCache': 'a pure function of the text',
    'utils/claude-service-status.ts memoryCache': 'one status page for everyone, checked for age',
    'utils/colors.ts COLOR_MAP': 'rebuilt by every render (updateColorMap)',
    'utils/config.ts settingsPath': 'set for every request (initConfigPath)',
    'utils/config.ts lastLoadError': 'reset by every load',
    'utils/config.ts lastLoadIssuePath': 'reset by every load',
    'utils/config.ts lastLoadRepaired': 'reset by every load',
    'utils/config.ts unsavedMigration': 'reset by every load',
    'utils/config.ts newerFileVersion': 'reset by every load',
    'utils/custom-command.ts customCommandCache': 'keyed by command and directory, checked for age',
    'utils/dev-reload.ts reloadRequested': 'TUI only',
    'utils/git.ts gitCommandCache': 'keyed by directory and command, checked for age and repository changes',
    'utils/jsonl-metrics.ts subagentSpeedCache': 'keyed by file, checked for changes to it',
    'utils/lazy-https.ts https': 'the node:https module',
    'utils/model-context.ts cachedEnvRaw': 'remembered with the value it was read from',
    'utils/model-context.ts cachedEnvResult': 'remembered with the value it was read from',
    'utils/model-context.ts hasCachedEnv': 'remembered with the value it was read from',
    'utils/powerline.ts fontsInstalledThisSession': 'TUI only',
    'utils/profile.ts profile': 'only started by a process\'s own render',
    'utils/profile.ts phaseStart': 'only started by a process\'s own render',
    'utils/render-server.ts currentEnvironment': 'what the last request put in process.env, the same in every render',
    'utils/session-usage-history.ts lastResponseCache': 'keyed by file, checked for changes to it',
    'utils/test-progress.ts runEventsCache': 'keyed by file, checked for changes to it',
    'utils/threshold-colors.ts thresholdColoredItems': 'weak, on items each render creates',
    'utils/usage-fetch.ts staleUsageFallbacks': 'weak, on the usage objects themselves',
    'widgets/shared/ink.ts Box': 'TUI only',
    'widgets/shared/ink.ts Text': 'TUI only',
    'widgets/shared/ink.ts useInput': 'TUI only'
};

const MODULE_STATE = /^(?:export )?(?:let ([A-Za-z_$][\w$]*)|const ([A-Za-z_$][\w$]*)(?:: [^=]+)? = new (?:Map|Set|WeakMap|WeakSet)(?:<[^(]*>)?\(\))/gm;

function moduleState(): string[] {
    const found: string[] = [];
    for (const dir of ['utils', 'widgets', 'types']) {
        for (const entry of fs.readdirSync(path.join(SRC, dir), { recursive: true, encoding: 'utf8' })) {
            if (!/\.tsx?$/.test(entry) || entry.includes('__tests__')) {
                continue;
            }
            const file = path.join(dir, entry);
            for (const match of fs.readFileSync(path.join(SRC, file), 'utf8').matchAll(MODULE_STATE)) {
                found.push(`${file.split(path.sep).join('/')} ${match[1] ?? match[2] ?? ''}`);
            }
        }
    }
    return found.sort();
}

describe('module state and the render server', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('is all either reset before each render or safe to share', () => {
        const listed = [...Object.keys(RESET_EACH_RENDER), ...Object.keys(SAFE_TO_SHARE)].sort();
        expect(moduleState()).toEqual(listed);
    });

    it('never writes to process.env, which the render server remembers the contents of', () => {
        const writers = fs.readdirSync(SRC, { recursive: true, encoding: 'utf8' })
            .filter(file => /\.tsx?$/.test(file) && !file.includes('__tests__') && file !== path.join('utils', 'render-server.ts'))
            .filter(file => /process\.env(?:\.\w+|\[[^\]]+\])\s*(?:\?\?|\|\||&&)?=(?!=)|delete process\.env|(?:deleteProperty|assign)\(process\.env/.test(fs.readFileSync(path.join(SRC, file), 'utf8')));
        expect(writers).toEqual([]);
    });

    it('resets what it lists before each render', () => {
        const resets = [
            vi.spyOn(styledBar, 'resetBarTicksThisRun'),
            vi.spyOn(executablePath, 'resetResolvedExecutables'),
            vi.spyOn(git, 'resetGitRunState'),
            vi.spyOn(terminal, 'resetTerminalWidthCache'),
            vi.spyOn(usageFetch, 'resetUsageMemoryCache')
        ];
        resetRunState();
        for (const reset of resets) {
            expect(reset).toHaveBeenCalledTimes(1);
        }
        const resetModules = new Set(Object.keys(RESET_EACH_RENDER).map(key => key.split(' ')[0]));
        expect(resetModules.size).toBe(resets.length);
    });
});
