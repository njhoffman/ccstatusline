import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    getCacheRoot,
    pruneCaches
} from '../utils/cache-prune';
import {
    getClaudeSettingsPath,
    getStatusLineConfigPath,
    isGlobalStatusLineCommand,
    isKnownCommand,
    isRenderServerClientCommand
} from '../utils/claude-settings';
import {
    diagnoseSettings,
    resolveConfigPath
} from '../utils/config';
import { getCommandResolutionPaths } from '../utils/global-command-resolution';
import {
    BUILD_FILE,
    CLIENT_FILE,
    checkInstall,
    findCheckoutRoot,
    getBinDir,
    readPackageVersion,
    resolveLink
} from '../utils/install-check';
import { getSocketPath } from '../utils/render-server';
import { getDrawIntervalSeconds } from '../utils/widget-refresh';
import { isKnownWidgetType } from '../utils/widgets';

import { helpColor } from './help';
import type { CliIo } from './main';
import { PROGRAM } from './spec';

// ccstatusline doctor: a line per check, ok, info, warn or fail, then the
// caches with their sizes. It reads and probes, and writes nothing but what
// --prune removes. The exit status is 1 when a check fails.

export type DoctorStatus = 'ok' | 'info' | 'warn' | 'fail';

export interface DoctorFinding {
    status: DoctorStatus;
    check: string;
    text: string;
    // Lines under it, such as each invalid setting
    details?: string[];
}

export interface DoctorEnvironment {
    // The checkout the running build belongs to, or null when it isn't one
    root: string | null;
    binDir: string;
    home: string;
    cacheRoot: string;
    socketPath: string;
    claudeSettingsPath: string;
    // The ccstatusline settings file when the status line command names none
    defaultSettingsPath: string;
    // Where a command name resolves on PATH, first match first
    which: (command: string) => string[];
    buildVersion?: (build: string) => string | null;
    now: number;
}

export interface DoctorOptions {
    prune: boolean;
    environment?: Partial<DoctorEnvironment>;
}

const SOCKET_TIMEOUT_MS = 1000;

function defaultEnvironment(): DoctorEnvironment {
    return {
        root: findCheckoutRoot(path.dirname(fileURLToPath(import.meta.url))),
        binDir: getBinDir(),
        home: os.homedir(),
        cacheRoot: getCacheRoot(),
        socketPath: getSocketPath(),
        claudeSettingsPath: getClaudeSettingsPath(),
        defaultSettingsPath: resolveConfigPath(),
        which: command => getCommandResolutionPaths(command),
        now: Date.now()
    };
}

function readStart(file: string, length: number): Buffer | null {
    try {
        const fd = fs.openSync(file, 'r');
        try {
            const buffer = Buffer.alloc(length);
            const read = fs.readSync(fd, buffer, 0, length, 0);
            return buffer.subarray(0, read);
        } finally {
            fs.closeSync(fd);
        }
    } catch {
        return null;
    }
}

function isExecutable(file: string): boolean {
    try {
        fs.accessSync(file, fs.constants.X_OK);
        return fs.statSync(file).isFile();
    } catch {
        return false;
    }
}

function exists(file: string): boolean {
    try {
        fs.lstatSync(file);
        return true;
    } catch {
        return false;
    }
}

/** Whether a server accepts a connection on the socket within a second. */
export function socketAnswers(socketPath: string, timeoutMs = SOCKET_TIMEOUT_MS): Promise<boolean> {
    return new Promise((resolve) => {
        const probe = net.connect(socketPath);
        const done = (answering: boolean) => {
            clearTimeout(timer);
            probe.destroy();
            resolve(answering);
        };
        const timer = setTimeout(() => { done(false); }, timeoutMs);
        probe.once('connect', () => { done(true); });
        probe.once('error', () => { done(false); });
    });
}

type ClientKind = 'compiled' | 'script' | 'missing';

function clientKind(root: string): ClientKind {
    const start = readStart(path.join(root, CLIENT_FILE), 4);
    if (start === null) {
        return 'missing';
    }
    return start.equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46])) ? 'compiled' : 'script';
}

interface StatusLineInfo {
    command: string | null;
    refreshInterval: unknown;
    // Whether the status line draws through ccstatusline-client
    usesClient: boolean;
    findings: DoctorFinding[];
}

function readStatusLine(env: DoctorEnvironment, show: (file: string) => string): StatusLineInfo {
    const settingsFile = show(env.claudeSettingsPath);
    let text: string;
    try {
        text = fs.readFileSync(env.claudeSettingsPath, 'utf-8');
    } catch {
        return { command: null, refreshInterval: undefined, usesClient: false, findings: [{ status: 'warn', check: 'statusLine', text: `no ${settingsFile}: Claude Code runs no status line` }] };
    }
    let data: unknown;
    try {
        data = JSON.parse(text);
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        return { command: null, refreshInterval: undefined, usesClient: false, findings: [{ status: 'fail', check: 'statusLine', text: `${settingsFile} is not valid JSON: ${reason}` }] };
    }
    const statusLine = typeof data === 'object' && data !== null ? (data as { statusLine?: { command?: unknown; refreshInterval?: unknown } }).statusLine : undefined;
    const command = typeof statusLine?.command === 'string' ? statusLine.command : null;
    if (command === null) {
        return { command: null, refreshInterval: undefined, usesClient: false, findings: [{ status: 'warn', check: 'statusLine', text: `${settingsFile} has no statusLine command; the editor's install sets one` }] };
    }
    return {
        command,
        refreshInterval: statusLine?.refreshInterval,
        usesClient: isRenderServerClientCommand(command),
        findings: [commandFinding(command, env, show)]
    };
}

function commandFinding(command: string, env: DoctorEnvironment, show: (file: string) => string): DoctorFinding {
    const check = 'statusLine';
    if (!isKnownCommand(command)) {
        return { status: 'warn', check, text: `runs '${command}', which is no ccstatusline command` };
    }
    if (!isRenderServerClientCommand(command) && !isGlobalStatusLineCommand(command)) {
        if (command.includes('ccstatusline@')) {
            return { status: 'warn', check, text: `runs '${command}', the npm release, not the local build` };
        }
        return { status: 'info', check, text: `runs '${command}', from the source` };
    }
    const program = command.split(/\s+/)[0] ?? '';
    const resolved = program.includes('/') ? (exists(program) ? program : undefined) : env.which(program)[0];
    if (resolved === undefined) {
        return { status: 'fail', check, text: `runs '${command}', but ${program} is not on PATH` };
    }
    const target = resolveLink(resolved) ?? resolved;
    if (env.root !== null) {
        const builds = [path.join(env.root, BUILD_FILE), path.join(env.root, CLIENT_FILE)];
        if (!builds.includes(target)) {
            return { status: 'warn', check, text: `runs '${command}', which is ${show(target)}, not this checkout's build` };
        }
    }
    return { status: 'ok', check, text: `runs '${command}' (${show(target)})` };
}

function refreshFinding(interval: unknown, wanted: number | null): DoctorFinding {
    const check = 'refreshInterval';
    if (interval === undefined || interval === null) {
        return wanted === null
            ? { status: 'info', check, text: 'not set: the line redraws when Claude Code updates it' }
            : { status: 'warn', check, text: `not set, but the settings ask for a draw every ${wanted} s; the editor's save sets it` };
    }
    if (typeof interval !== 'number' || !Number.isFinite(interval) || interval <= 0) {
        return { status: 'fail', check, text: `${JSON.stringify(interval)} is not a positive number of seconds` };
    }
    if (wanted !== null && wanted !== interval) {
        return { status: 'warn', check, text: `every ${interval} s, but the settings ask for every ${wanted} s; the editor's save sets it` };
    }
    return { status: 'ok', check, text: `every ${interval} s` };
}

interface SettingsCheck {
    findings: DoctorFinding[];
    drawInterval: number | null;
}

function settingsFindings(file: string, show: (file: string) => string): SettingsCheck {
    const check = 'settings';
    const shown = show(file);
    let text: string;
    try {
        text = fs.readFileSync(file, 'utf-8');
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            return { findings: [{ status: 'info', check, text: `no ${shown} yet: the defaults apply` }], drawInterval: null };
        }
        return { findings: [{ status: 'fail', check, text: `${shown} cannot be read: ${(error as Error).message}` }], drawInterval: null };
    }
    let data: unknown;
    try {
        data = JSON.parse(text);
    } catch (error) {
        return { findings: [{ status: 'fail', check, text: `${shown} is not valid JSON: ${(error as Error).message}` }], drawInterval: null };
    }

    const diagnosis = diagnoseSettings(data);
    const findings: DoctorFinding[] = [];
    if (diagnosis.issues.length > 0) {
        const count = diagnosis.issues.length;
        findings.push({
            status: 'fail',
            check,
            text: `${shown} has ${count} invalid value${count === 1 ? '' : 's'}, which the status line leaves out`,
            details: diagnosis.issues.map(issue => `${issue.path || '(the file)'}: ${issue.message}`)
        });
    }
    if (diagnosis.newerVersion !== null) {
        findings.push({ status: 'warn', check, text: `${shown} is from a newer ccstatusline (settings version ${diagnosis.newerVersion})` });
    }
    if (diagnosis.migratedFrom !== null) {
        findings.push({ status: 'info', check, text: `${shown} is at settings version ${diagnosis.migratedFrom}; the next load migrates it and keeps a backup` });
    }
    const unknown = unknownWidgetTypes(data);
    if (unknown.length > 0) {
        findings.push({
            status: 'warn',
            check,
            text: `${shown} has widget types this release doesn't know, which draw nothing`,
            details: unknown
        });
    }
    if (findings.length === 0) {
        findings.push({ status: 'ok', check, text: `${shown} is valid` });
    }
    return { findings, drawInterval: diagnosis.settings ? getDrawIntervalSeconds(diagnosis.settings) : null };
}

// The items of the file's lines whose type no widget has, read from the file as
// it is, so an invalid file has them named too
function unknownWidgetTypes(data: unknown): string[] {
    const lines = typeof data === 'object' && data !== null ? (data as { lines?: unknown }).lines : undefined;
    const found: string[] = [];
    if (!Array.isArray(lines)) {
        return found;
    }
    lines.forEach((line: unknown, lineIndex) => {
        if (!Array.isArray(line)) {
            return;
        }
        line.forEach((item: unknown, itemIndex) => {
            const type = typeof item === 'object' && item !== null ? (item as { type?: unknown }).type : undefined;
            if (typeof type === 'string' && !isKnownWidgetType(type)) {
                found.push(`lines[${lineIndex}][${itemIndex}].type: ${type}`);
            }
        });
    });
    return found;
}

function installFindings(env: DoctorEnvironment, usesClient: boolean, show: (file: string) => string): DoctorFinding[] {
    const root = env.root;
    if (root === null) {
        return [{ status: 'info', check: 'build', text: 'not run from a checkout: the install checks are skipped' }];
    }
    const problems = checkInstall(root, { binDir: env.binDir, buildVersion: env.buildVersion });
    const findings: DoctorFinding[] = [];
    if (problems.some(problem => problem.kind === 'no-build')) {
        return [{ status: 'fail', check: 'build', text: `no ${show(path.join(root, BUILD_FILE))}: just install builds it` }];
    }
    const version = problems.find(problem => problem.kind === 'version');
    const newer = problems.find(problem => problem.kind === 'newer-source');
    if (version) {
        findings.push({ status: 'fail', check: 'build', text: `${version.message}: just install rebuilds it` });
    }
    if (newer) {
        findings.push({ status: 'warn', check: 'build', text: `${newer.message}: just install rebuilds it` });
    }
    if (!version && !newer) {
        findings.push({ status: 'ok', check: 'build', text: `${BUILD_FILE} is ${readPackageVersion(root) ?? 'built'}, newer than every source file` });
    }

    const link = path.join(env.binDir, 'ccstatusline');
    findings.push(problems.some(problem => problem.kind === 'link')
        ? { status: 'fail', check: 'link', text: `${show(link)} ${exists(link) ? `links to ${show(resolveLink(link) ?? 'nothing')}` : 'is missing'}, not ${show(path.join(root, BUILD_FILE))}: just install links it` }
        : { status: 'ok', check: 'link', text: `${show(link)} -> ${show(path.join(root, BUILD_FILE))}` });

    const clientLink = path.join(env.binDir, 'ccstatusline-client');
    const clientBuild = path.join(root, CLIENT_FILE);
    if (resolveLink(clientLink) === clientBuild) {
        findings.push({ status: 'ok', check: 'link', text: `${show(clientLink)} -> ${show(clientBuild)}` });
    } else if (exists(clientLink)) {
        findings.push({ status: usesClient ? 'fail' : 'warn', check: 'link', text: `${show(clientLink)} links to ${show(resolveLink(clientLink) ?? 'nothing')}, not ${show(clientBuild)}: just install links it` });
    } else {
        findings.push({ status: usesClient ? 'fail' : 'info', check: 'link', text: `no ${show(clientLink)}: just install links it` });
    }

    const kind = clientKind(root);
    const script = `${clientBuild}.sh`;
    if (kind === 'compiled') {
        findings.push(isExecutable(script)
            ? { status: 'ok', check: 'client', text: `${CLIENT_FILE} is compiled, with ${path.basename(script)} beside it for what it leaves to the script` }
            : { status: 'fail', check: 'client', text: `${CLIENT_FILE} is compiled, but ${show(script)}, which it runs for all but a draw, is missing or not executable: just install builds it` });
    } else if (kind === 'script') {
        findings.push({ status: 'ok', check: 'client', text: `${CLIENT_FILE} is the portable sh script` });
    } else {
        findings.push({ status: usesClient ? 'fail' : 'warn', check: 'client', text: `no ${CLIENT_FILE}: just install builds it` });
    }

    const socat = env.which('socat')[0];
    if (kind === 'script') {
        findings.push(socat === undefined
            ? { status: 'warn', check: 'socat', text: 'not installed: the sh client draws without the render server' }
            : { status: 'ok', check: 'socat', text: `${show(socat)}, for the sh client` });
    } else {
        findings.push({ status: 'info', check: 'socat', text: `${socat === undefined ? 'not installed' : show(socat)}: only the portable sh client needs it` });
    }
    return findings;
}

async function serverFinding(env: DoctorEnvironment, show: (file: string) => string): Promise<DoctorFinding> {
    const socket = show(env.socketPath);
    if (!exists(env.socketPath)) {
        return { status: 'info', check: 'server', text: `not running (no ${socket}): the client starts one on its next draw` };
    }
    return await socketAnswers(env.socketPath)
        ? { status: 'ok', check: 'server', text: `answering at ${socket}` }
        : { status: 'warn', check: 'server', text: `${socket} is there, but no server answers: the client replaces it on its next draw` };
}

interface CacheUse {
    files: number;
    bytes: number;
}

function measure(target: string): CacheUse {
    const use: CacheUse = { files: 0, bytes: 0 };
    const pending = [target];
    while (pending.length > 0) {
        const current = pending.pop() ?? '';
        let stats: fs.Stats;
        try {
            stats = fs.lstatSync(current);
        } catch {
            continue;
        }
        if (stats.isDirectory()) {
            try {
                pending.push(...fs.readdirSync(current).map(name => path.join(current, name)));
            } catch {
                // Unreadable: counted as empty
            }
        } else {
            use.files++;
            use.bytes += stats.size;
        }
    }
    return use;
}

/** The cache folder's folders, each with its files and bytes; its own files together under '.'. */
export function measureCaches(root: string): [name: string, use: CacheUse][] {
    let entries: fs.Dirent[];
    try {
        entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
        return [];
    }
    const top: CacheUse = { files: 0, bytes: 0 };
    const folders: [string, CacheUse][] = [];
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        const use = measure(path.join(root, entry.name));
        if (entry.isDirectory()) {
            folders.push([entry.name, use]);
        } else {
            top.files += use.files;
            top.bytes += use.bytes;
        }
    }
    return top.files > 0 ? [['.', top], ...folders] : folders;
}

export function formatBytes(bytes: number): string {
    const units = ['B', 'KB', 'MB', 'GB'];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit++;
    }
    return unit === 0 ? `${value} B` : `${value.toFixed(1)} ${units[unit]}`;
}

function total(caches: [string, CacheUse][]): CacheUse {
    return caches.reduce((sum, [, use]) => ({ files: sum.files + use.files, bytes: sum.bytes + use.bytes }), { files: 0, bytes: 0 });
}

const files = (count: number) => `${count} file${count === 1 ? '' : 's'}`;

/** Every check, in the order doctor prints them. */
export async function collectFindings(options: DoctorOptions): Promise<{ findings: DoctorFinding[]; env: DoctorEnvironment }> {
    const env = { ...defaultEnvironment(), ...options.environment };
    const show = (file: string) => (file === env.home || file.startsWith(`${env.home}${path.sep}`) ? `~${file.slice(env.home.length)}` : file);

    const statusLine = readStatusLine(env, show);
    // The file the status line command names, else the default one
    const named = statusLine.command === null ? resolveConfigPath() : getStatusLineConfigPath(statusLine.command);
    const settingsFile = named === resolveConfigPath() ? env.defaultSettingsPath : named;
    const settings = settingsFile === null
        ? { findings: [{ status: 'fail' as const, check: 'settings', text: `the statusLine command's --config names no file` }], drawInterval: null }
        : settingsFindings(settingsFile, show);

    const findings: DoctorFinding[] = [
        ...installFindings(env, statusLine.usesClient, show),
        await serverFinding(env, show),
        ...statusLine.findings,
        ...(statusLine.command === null ? [] : [refreshFinding(statusLine.refreshInterval, settings.drawInterval)]),
        ...settings.findings
    ];

    if (options.prune) {
        const before = total(measureCaches(env.cacheRoot));
        pruneCaches(env.cacheRoot, env.now);
        const after = total(measureCaches(env.cacheRoot));
        const removed = before.files - after.files;
        findings.push({ status: 'ok', check: 'prune', text: `removed ${files(removed)} (${formatBytes(Math.max(before.bytes - after.bytes, 0))}) from ${show(env.cacheRoot)}` });
    }
    return { findings, env };
}

const STATUS_COLORS: Record<DoctorStatus, string> = { ok: '32', info: '36', warn: '33', fail: '31' };

export async function runDoctor(options: DoctorOptions, io: CliIo): Promise<number> {
    const color = helpColor(io.env, io.isTTY);
    const paint = (code: string, text: string) => (color ? `\x1b[${code}m${text}\x1b[0m` : text);
    const { findings, env } = await collectFindings(options);
    const checkWidth = Math.max(...findings.map(finding => finding.check.length));

    for (const finding of findings) {
        const status = paint(STATUS_COLORS[finding.status], finding.status.padEnd(4));
        io.out(`${status}  ${finding.check.padEnd(checkWidth)}  ${finding.text}`);
        for (const detail of finding.details ?? []) {
            io.out(`${' '.repeat(6 + checkWidth + 2)}${detail}`);
        }
    }

    const caches = measureCaches(env.cacheRoot);
    const shownRoot = env.cacheRoot.startsWith(`${env.home}${path.sep}`) ? `~${env.cacheRoot.slice(env.home.length)}` : env.cacheRoot;
    io.out('');
    if (caches.length === 0) {
        io.out(`No caches in ${shownRoot}`);
    } else {
        const sum = total(caches);
        io.out(`Caches in ${shownRoot}: ${formatBytes(sum.bytes)} in ${files(sum.files)}`);
        const nameWidth = Math.max(...caches.map(([name]) => name.length));
        const countWidth = Math.max(...caches.map(([, use]) => files(use.files).length));
        for (const [name, use] of caches) {
            io.out(`  ${name.padEnd(nameWidth)}  ${files(use.files).padStart(countWidth)}  ${formatBytes(use.bytes).padStart(8)}`);
        }
    }

    const failed = findings.filter(finding => finding.status === 'fail').length;
    const warned = findings.filter(finding => finding.status === 'warn').length;
    io.out('');
    io.out(failed + warned === 0
        ? `${PROGRAM} doctor: no problems found`
        : `${PROGRAM} doctor: ${failed} failed, ${warned} to look at`);
    return failed > 0 ? 1 : 0;
}
