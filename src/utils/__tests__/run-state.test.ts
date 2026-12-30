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
import * as renderBudget from '../render-budget';
import { resetRunState } from '../run-state';
import * as terminal from '../terminal';
import * as usageFetch from '../usage-fetch';

// The render server renders for many sessions in one process, so state a
// module keeps across renders must be reset before each one (resetRunState)
// or be safe to share. Every piece of module state is listed here; a new one
// fails this test until it is sorted into one list or the other. Module state
// is a module-level `let`, an empty Map or Set (or one the module adds to), a
// const computed at load from HOME, the environment or the directory (the
// server's own, not the session's: resolve those per use instead), and an
// object or array literal the module changes.

const SRC = path.join(import.meta.dir, '..', '..');

const RESET_EACH_RENDER: Record<string, string> = {
    'widgets/shared/styled-bar.ts ticksThisRun': 'counts this render\'s bar draws',
    'utils/executable-path.ts resolvedExecutables': 'depends on PATH',
    'utils/git.ts filterOverrideCache': 'no expiry; a filter driver added since must not run',
    'utils/git.ts refsFingerprintCache': 'refs changed since the last render must show',
    'utils/render-budget.ts renderDeadline': 'the client a request came from (set after the reset)',
    'utils/render-budget.ts deferredRefreshes': 'this render\'s widgets, run after its answer',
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
    'utils/widgets.ts widgetRegistryInstance': 'the same widget instances for every render, made on first use',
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
    'utils/executable-path.ts DEFAULT_LOOKUP': 'holds process.env itself, whose contents each request replaces',
    'utils/git.ts gitCommandCache': 'keyed by directory and command, checked for age and repository changes',
    'utils/jsonl-metrics.ts subagentSpeedCache': 'keyed by file, checked for changes to it',
    'utils/lazy-https.ts https': 'the node:https module',
    'utils/model-context.ts cachedEnvRaw': 'remembered with the value it was read from',
    'utils/model-context.ts cachedEnvResult': 'remembered with the value it was read from',
    'utils/model-context.ts hasCachedEnv': 'remembered with the value it was read from',
    'utils/powerline.ts fontsInstalledThisSession': 'TUI only',
    'utils/profile.ts profile': 'only started by a process\'s own render',
    'utils/profile.ts phaseStart': 'only started by a process\'s own render',
    'utils/render-budget.ts collectWidgetTimes': 'turned on once by the render server for its life',
    'utils/render-budget.ts widgetTimes': 'the render server\'s statistics: render times by widget type, nothing of a session\'s',
    'utils/render-server.ts currentEnvironment': 'what the last request put in process.env, the same in every render',
    'utils/session-usage-history.ts lastResponseCache': 'keyed by file, checked for changes to it',
    'utils/test-progress.ts runEventsCache': 'keyed by file, checked for changes to it',
    'utils/threshold-colors.ts thresholdColoredItems': 'weak, on items each render creates',
    'utils/usage-fetch.ts staleUsageFallbacks': 'weak, on the usage objects themselves',
    'widgets/shared/ink.ts Box': 'TUI only',
    'widgets/shared/ink.ts Text': 'TUI only',
    'widgets/shared/ink.ts useInput': 'TUI only'
};

// What the guard looks for in module-level declarations (a line that starts
// with `let` or `const`, its initializer running to the next top-level line)
type StateKind
    = 'let' // reassigned module variable
        | 'collection' // `new Map()`, `new Set()` and their weak kinds
        | 'read at load' // computed from HOME, the environment or the directory when the module loaded
        | 'mutated literal'; // an object or array literal the module changes later

interface ModuleStateEntry {
    key: string;
    kind: StateKind;
}

const DECLARATION = /^(?:export )?(?:(let)|const) ([A-Za-z_$][\w$]*)(?:: [^=\n;]+)?(?: = ([\s\S]*?))?;?(?=\n(?![\s})\]])|$(?![\s\S]))/gm;
const FUNCTION_DECLARATION = /^(?:export )?(?:async )?function\*? ([A-Za-z_$][\w$]*)[\s\S]*?\n\}/gm;
const ARROW_FUNCTION = /^(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)(?:\s*:\s*[^=]+?)?\s*=>/;
const EMPTY_COLLECTION = /^new (?:Map|Set|WeakMap|WeakSet)(?:<[^(]*>)?\(\)/;
const COLLECTION = /^new (?:Map|Set|WeakMap|WeakSet)\b/;
// os.homedir() and os.tmpdir() read HOME and TMPDIR; the server swaps the
// environment and directory for each request
const READS_SESSION = /\bhomedir\(|\bprocess\.env\b|\bprocess\.cwd\(|\btmpdir\(/;

function escapeRegExp(text: string): string {
    return text.replace(/[$]/g, '\\$');
}

// Arrow function bodies run when called, not when the module loads
function withoutArrowBodies(text: string): string {
    let kept = '';
    let from = 0;
    while (from < text.length) {
        const arrow = text.indexOf('=>', from);
        if (arrow < 0) {
            return kept + text.slice(from);
        }
        kept += text.slice(from, arrow);
        let end = arrow + 2;
        while (text[end] === ' ') {
            end++;
        }
        if (text[end] === '{') {
            let depth = 0;
            for (; end < text.length; end++) {
                if (text[end] === '{') {
                    depth++;
                } else if (text[end] === '}' && --depth === 0) {
                    end++;
                    break;
                }
            }
        } else {
            const lineEnd = text.indexOf('\n', end);
            end = lineEnd < 0 ? text.length : lineEnd;
        }
        from = end;
    }
    return kept;
}

// Functions that read HOME, the environment or the directory, themselves or
// through another such function, by name across every source file
function sessionReadingFunctions(sources: Record<string, string>): Set<string> {
    const bodies = new Map<string, string>();
    for (const source of Object.values(sources)) {
        for (const match of source.matchAll(FUNCTION_DECLARATION)) {
            const name = match[1] ?? '';
            bodies.set(name, (bodies.get(name) ?? '') + match[0]);
        }
        for (const match of source.matchAll(DECLARATION)) {
            const name = match[2] ?? '';
            const initializer = match[3] ?? '';
            if (ARROW_FUNCTION.test(initializer)) {
                bodies.set(name, (bodies.get(name) ?? '') + initializer);
            }
        }
    }
    // What each function calls, then those that read or call a reader, until none is added
    const calls = new Map<string, Set<string>>();
    const readers = new Set<string>();
    for (const [name, body] of bodies) {
        calls.set(name, new Set([...body.matchAll(/\b([A-Za-z_$][\w$]*)\(/g)].map(match => match[1] ?? '')));
        if (READS_SESSION.test(body)) {
            readers.add(name);
        }
    }
    for (let changed = true; changed;) {
        changed = false;
        for (const [name, called] of calls) {
            if (!readers.has(name) && [...called].some(other => readers.has(other))) {
                readers.add(name);
                changed = true;
            }
        }
    }
    return readers;
}

function callsAny(names: Iterable<string>): RegExp | null {
    const list = [...names];
    return list.length > 0 ? new RegExp(`\\b(?:${list.map(escapeRegExp).join('|')})\\(`) : null;
}

function isMutated(name: string, source: string): boolean {
    const id = escapeRegExp(name);
    return new RegExp([
        `\\b${id}\\.(?:set|add|delete|clear)\\(`,
        `\\b${id}(?:\\.[\\w$]+|\\[[^\\]]*\\])+\\s*(?:[-+*/|&?]{0,3}=(?!=)|\\+\\+|--)`,
        `\\b${id}\\.(?:push|unshift|splice|pop|shift|sort|reverse|fill)\\(`,
        `Object\\.assign\\(${id}\\b`,
        `delete ${id}[.[]`
    ].join('|')).test(source);
}

/** Module state in the files of `sources` that `inScope` accepts, keyed `file identifier`. */
function findModuleState(sources: Record<string, string>, inScope: (file: string) => boolean): ModuleStateEntry[] {
    const callsReader = callsAny(sessionReadingFunctions(sources));
    const found: ModuleStateEntry[] = [];
    for (const [file, source] of Object.entries(sources)) {
        if (!inScope(file)) {
            continue;
        }
        // A const computed from one read at load is read at load too
        const readAtLoad: string[] = [];
        for (const match of source.matchAll(DECLARATION)) {
            const name = match[2] ?? '';
            const initializer = match[3] ?? '';
            let kind: StateKind | null = null;
            if (match[1]) {
                kind = 'let';
            } else if (ARROW_FUNCTION.test(initializer)) {
                continue;
            } else if (EMPTY_COLLECTION.test(initializer) || (COLLECTION.test(initializer) && isMutated(name, source))) {
                kind = 'collection';
            } else {
                const evaluated = withoutArrowBodies(initializer);
                const usesReadAtLoad = readAtLoad.some(other => new RegExp(`\\b${escapeRegExp(other)}\\b`).test(evaluated));
                if (READS_SESSION.test(evaluated) || callsReader?.test(evaluated) || usesReadAtLoad) {
                    kind = 'read at load';
                    readAtLoad.push(name);
                } else if (/^[[{]/.test(initializer) && isMutated(name, source)) {
                    kind = 'mutated literal';
                }
            }
            if (kind) {
                found.push({ key: `${file} ${name}`, kind });
            }
        }
    }
    return found.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

function sourceFiles(): Record<string, string> {
    const sources: Record<string, string> = {};
    for (const entry of fs.readdirSync(SRC, { recursive: true, encoding: 'utf8' })) {
        if (/\.tsx?$/.test(entry) && !entry.includes('__tests__')) {
            sources[entry.split(path.sep).join('/')] = fs.readFileSync(path.join(SRC, entry), 'utf8');
        }
    }
    return sources;
}

// The render path: what piped mode and the server load
const inRenderPath = (file: string): boolean => /^(?:utils|widgets|types)\//.test(file);

describe('the module state guard', () => {
    function kinds(sources: Record<string, string>): string[] {
        return findModuleState(sources, () => true).map(entry => `${entry.key}: ${entry.kind}`);
    }

    it('finds variables, collections, paths read at load and mutated literals', () => {
        expect(kinds({
            'a.ts': [
                'let count = 0;',
                'let last: string | undefined;',
                'const seen = new Map<string, number>();',
                'const CACHE_DIR = path.join(os.homedir(), \'.cache\');',
                'const CACHE_FILE = path.join(CACHE_DIR, \'x.json\');',
                'const deps = {',
                '    now: () => Date.now(),',
                '    cachePath: defaultPath()',
                '};',
                'const entries: string[] = [];',
                'const byKey: Record<string, number> = {};',
                'export function add(key: string): void {',
                '    entries.push(key);',
                '    byKey[key] = 1;',
                '}'
            ].join('\n'),
            'b.ts': [
                'export function defaultPath(): string {',
                '    return configDir();',
                '}',
                'function configDir(): string {',
                '    return process.env.CONFIG ?? \'\';',
                '}'
            ].join('\n')
        })).toEqual([
            'a.ts CACHE_DIR: read at load',
            'a.ts CACHE_FILE: read at load',
            'a.ts byKey: mutated literal',
            'a.ts count: let',
            'a.ts deps: read at load',
            'a.ts entries: mutated literal',
            'a.ts last: let',
            'a.ts seen: collection'
        ]);
    });

    it('passes functions, reads inside arrow functions and literals that never change', () => {
        expect(kinds({
            'a.ts': [
                'const cacheDir = () => path.join(os.homedir(), \'.cache\');',
                'const deps = {',
                '    home: () => os.homedir(),',
                '    read: (p: string) => {',
                '        return process.env[p];',
                '    }',
                '};',
                'const NAMES = [\'a\', \'b\'];',
                'const EMPTY: string[] = [];',
                'export function longest(): number {',
                '    return NAMES.length >= EMPTY.length ? 1 : 0;',
                '}'
            ].join('\n')
        })).toEqual([]);
    });
});

describe('module state and the render server', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('is all either reset before each render or safe to share', () => {
        const found = findModuleState(sourceFiles(), inRenderPath);
        const listed = new Set([...Object.keys(RESET_EACH_RENDER), ...Object.keys(SAFE_TO_SHARE)]);
        const unlisted = found.filter(entry => !listed.has(entry.key)).map(entry => `${entry.key} (${entry.kind})`);
        expect(unlisted, 'module state that outlives a render: resolve it per use, reset it in resetRunState or list why it is safe to share').toEqual([]);
        const foundKeys = new Set(found.map(entry => entry.key));
        const stale = [...listed].filter(key => !foundKeys.has(key)).sort();
        expect(stale, 'listed module state that is no longer there').toEqual([]);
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
            vi.spyOn(renderBudget, 'resetRenderBudget'),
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
