import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it
} from 'vitest';

import {
    CURRENT_VERSION,
    FORK_CURRENT_VERSION
} from '../../types/Settings';
import { PRUNE_STAMP_FILE } from '../../utils/cache-prune';
import { checkInstall } from '../../utils/install-check';
import {
    collectFindings,
    formatBytes,
    measureCaches,
    runDoctor,
    type DoctorEnvironment,
    type DoctorFinding
} from '../doctor';
import type { CliIo } from '../main';

const ELF = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0, 0, 0, 0]);
const DAY_MS = 24 * 60 * 60 * 1000;

let dir: string;
let env: DoctorEnvironment;
const servers: net.Server[] = [];

function write(file: string, text: string | Buffer, mode = 0o644): void {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, { mode });
}

function setClaudeSettings(statusLine: Record<string, unknown> | null): void {
    write(env.claudeSettingsPath, JSON.stringify(statusLine ? { statusLine } : {}));
}

function settingsFile(): string {
    return path.join(dir, 'home', '.config', 'ccstatusline', 'settings.json');
}

// A checkout with a current build, linked in the bin directory, a compiled
// client with its script, Claude's statusLine drawing through the client and
// valid settings
function healthyInstall(): void {
    const root = env.root ?? '';
    write(path.join(root, 'package.json'), JSON.stringify({ name: 'ccstatusline', version: '1.2.3' }));
    write(path.join(root, 'src', 'index.ts'), 'export {};');
    const past = new Date(Date.now() - DAY_MS);
    fs.utimesSync(path.join(root, 'src', 'index.ts'), past, past);
    fs.utimesSync(path.join(root, 'package.json'), past, past);
    write(path.join(root, 'dist', 'ccstatusline.js'), '', 0o755);
    write(path.join(root, 'dist', 'ccstatusline-client'), ELF, 0o755);
    write(path.join(root, 'dist', 'ccstatusline-client.sh'), '#!/bin/sh\n', 0o755);
    fs.mkdirSync(env.binDir, { recursive: true });
    fs.symlinkSync(path.join(root, 'dist', 'ccstatusline.js'), path.join(env.binDir, 'ccstatusline'));
    fs.symlinkSync(path.join(root, 'dist', 'ccstatusline-client'), path.join(env.binDir, 'ccstatusline-client'));
    setClaudeSettings({ type: 'command', command: `ccstatusline-client --config ${settingsFile()}`, refreshInterval: 10 });
    write(settingsFile(), JSON.stringify({ version: CURRENT_VERSION, forkVersion: FORK_CURRENT_VERSION, lines: [[{ id: '1', type: 'model' }]] }));
}

function byCheck(findings: DoctorFinding[], check: string): DoctorFinding[] {
    return findings.filter(finding => finding.check === check);
}

function fakeIo(): CliIo & { stdout: string[] } {
    const stdout: string[] = [];
    return {
        stdout,
        out: text => stdout.push(text),
        err: () => undefined,
        env: {},
        isTTY: false,
        columns: undefined,
        version: () => Promise.resolve('9.9.9')
    };
}

beforeEach(() => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-doctor-')));
    const root = path.join(dir, 'checkout');
    env = {
        root,
        binDir: path.join(dir, 'bin'),
        home: path.join(dir, 'home'),
        cacheRoot: path.join(dir, 'home', '.cache', 'ccstatusline'),
        socketPath: path.join(dir, 'render', 'server.sock'),
        claudeSettingsPath: path.join(dir, 'home', '.claude', 'settings.json'),
        defaultSettingsPath: settingsFile(),
        // The client resolves to the link in the bin directory, socat to nothing
        which: command => (command === 'socat' ? [] : [path.join(dir, 'bin', command)]),
        buildVersion: () => '1.2.3',
        now: Date.now()
    };
});

afterEach(() => {
    for (const server of servers.splice(0)) {
        server.close();
    }
    fs.rmSync(dir, { recursive: true, force: true });
});

describe('ccstatusline doctor', () => {
    it('finds nothing wrong with a current install, and exits 0', async () => {
        healthyInstall();
        const { findings } = await collectFindings({ prune: false, environment: env });
        expect(findings.filter(finding => finding.status === 'fail' || finding.status === 'warn')).toEqual([]);
        expect(byCheck(findings, 'build')[0]?.status).toBe('ok');
        expect(byCheck(findings, 'link').map(finding => finding.status)).toEqual(['ok', 'ok']);
        expect(byCheck(findings, 'client')[0]?.status).toBe('ok');
        expect(byCheck(findings, 'statusLine')[0]?.status).toBe('ok');
        expect(byCheck(findings, 'refreshInterval')[0]?.text).toBe('every 10 s');
        expect(byCheck(findings, 'settings')[0]?.status).toBe('ok');

        const io = fakeIo();
        expect(await runDoctor({ prune: false, environment: env }, io)).toBe(0);
        expect(io.stdout.at(-1)).toBe('ccstatusline doctor: no problems found');
        expect(io.stdout[0]).toMatch(/^ok {4}build /);
    });

    it('reports socat as info while the client is compiled, as a warning for the sh client', async () => {
        healthyInstall();
        const compiled = await collectFindings({ prune: false, environment: env });
        expect(byCheck(compiled.findings, 'socat')).toEqual([{ status: 'info', check: 'socat', text: 'not installed: only the portable sh client needs it' }]);

        write(path.join(env.root ?? '', 'dist', 'ccstatusline-client'), '#!/bin/sh\n', 0o755);
        const script = await collectFindings({ prune: false, environment: env });
        expect(byCheck(script.findings, 'client')[0]?.text).toContain('portable sh script');
        expect(byCheck(script.findings, 'socat')[0]?.status).toBe('warn');
    });

    it('fails a compiled client without the script it falls back on', async () => {
        healthyInstall();
        fs.rmSync(path.join(env.root ?? '', 'dist', 'ccstatusline-client.sh'));
        const { findings } = await collectFindings({ prune: false, environment: env });
        expect(byCheck(findings, 'client')[0]?.status).toBe('fail');
        expect(await runDoctor({ prune: false, environment: env }, fakeIo())).toBe(1);
    });

    it('fails a missing link and a build of another version, and warns of a newer source file', async () => {
        healthyInstall();
        fs.rmSync(path.join(env.binDir, 'ccstatusline'));
        write(path.join(env.root ?? '', 'src', 'new.ts'), 'export {};');
        const later = new Date(Date.now() + 60000);
        fs.utimesSync(path.join(env.root ?? '', 'src', 'new.ts'), later, later);
        const { findings } = await collectFindings({ prune: false, environment: { ...env, buildVersion: () => '1.0.0' } });
        expect(byCheck(findings, 'build').map(finding => [finding.status, finding.text])).toEqual([
            ['fail', 'dist/ccstatusline.js is 1.0.0, package.json is 1.2.3: just install rebuilds it'],
            ['warn', 'src/new.ts is newer than dist/ccstatusline.js: just install rebuilds it']
        ]);
        expect(byCheck(findings, 'link')[0]?.status).toBe('fail');
    });

    it('fails a missing client link only when the status line draws through the client', async () => {
        healthyInstall();
        fs.rmSync(path.join(env.binDir, 'ccstatusline-client'));
        expect(byCheck((await collectFindings({ prune: false, environment: env })).findings, 'link')[1]?.status).toBe('fail');
        setClaudeSettings({ type: 'command', command: `ccstatusline --config ${settingsFile()}` });
        expect(byCheck((await collectFindings({ prune: false, environment: env })).findings, 'link')[1]?.status).toBe('info');
    });

    it('lists every invalid setting with its path, and unknown widget types', async () => {
        healthyInstall();
        write(settingsFile(), JSON.stringify({
            version: CURRENT_VERSION,
            forkVersion: FORK_CURRENT_VERSION,
            lines: [[{ id: '1', type: 'model', color: 5 }, { id: '2', type: 'no-such-widget', bold: 'yes' }]]
        }));
        const { findings } = await collectFindings({ prune: false, environment: env });
        const [invalid, unknown] = byCheck(findings, 'settings');
        expect(invalid?.status).toBe('fail');
        expect(invalid?.details?.some(line => line.startsWith('lines[0][0].color: '))).toBe(true);
        expect(invalid?.details?.some(line => line.startsWith('lines[0][1].bold: '))).toBe(true);
        expect(unknown?.status).toBe('warn');
        expect(unknown?.details).toEqual(['lines[0][1].type: no-such-widget']);

        const io = fakeIo();
        expect(await runDoctor({ prune: false, environment: env }, io)).toBe(1);
        expect(io.stdout.some(line => /^ {6,}lines\[0\]\[0\]\.color: /.test(line))).toBe(true);
    });

    it('fails settings that are not JSON, and leaves the file as it was', async () => {
        healthyInstall();
        write(settingsFile(), '{ "lines": ');
        const { findings } = await collectFindings({ prune: false, environment: env });
        expect(byCheck(findings, 'settings')[0]?.status).toBe('fail');
        expect(fs.readFileSync(settingsFile(), 'utf-8')).toBe('{ "lines": ');
    });

    it('checks Claude Code\'s statusLine and refreshInterval', async () => {
        healthyInstall();
        setClaudeSettings({ type: 'command', command: 'npx -y ccstatusline@latest', refreshInterval: 0 });
        let findings = (await collectFindings({ prune: false, environment: env })).findings;
        expect(byCheck(findings, 'statusLine')[0]?.status).toBe('warn');
        expect(byCheck(findings, 'refreshInterval')[0]?.status).toBe('fail');

        setClaudeSettings({ type: 'command', command: 'ccstatusline' });
        findings = (await collectFindings({ prune: false, environment: { ...env, which: () => [] } })).findings;
        expect(byCheck(findings, 'statusLine')[0]?.status).toBe('fail');
        expect(byCheck(findings, 'refreshInterval')[0]?.status).toBe('info');

        setClaudeSettings(null);
        findings = (await collectFindings({ prune: false, environment: env })).findings;
        expect(byCheck(findings, 'statusLine')[0]?.status).toBe('warn');
        expect(byCheck(findings, 'refreshInterval')).toEqual([]);
    });

    it('tells a running server from a stale socket and from none', async () => {
        healthyInstall();
        expect(byCheck((await collectFindings({ prune: false, environment: env })).findings, 'server')[0]?.status).toBe('info');

        fs.mkdirSync(path.dirname(env.socketPath), { recursive: true });
        const server = net.createServer(connection => connection.end());
        servers.push(server);
        await new Promise<void>((resolve) => { server.listen(env.socketPath, resolve); });
        expect(byCheck((await collectFindings({ prune: false, environment: env })).findings, 'server')[0]?.status).toBe('ok');

        await new Promise<void>((resolve) => {
            server.close(() => { resolve(); });
        });
        // Node removes the socket on close, Bun leaves it: a file nothing listens on either way
        if (!fs.existsSync(env.socketPath)) {
            write(env.socketPath, '');
        }
        expect(byCheck((await collectFindings({ prune: false, environment: env })).findings, 'server')[0]?.status).toBe('warn');
    });

    it('skips the install checks when it runs from no checkout', async () => {
        const { findings } = await collectFindings({ prune: false, environment: { ...env, root: null } });
        expect(byCheck(findings, 'build')).toEqual([{ status: 'info', check: 'build', text: 'not run from a checkout: the install checks are skipped' }]);
        expect(byCheck(findings, 'link')).toEqual([]);
    });

    it('lists the caches by folder, and --prune removes what the janitor would', async () => {
        healthyInstall();
        const old = new Date(Date.now() - 30 * DAY_MS);
        write(path.join(env.cacheRoot, 'git-cache', 'git-0123abcd.json'), '{}');
        fs.utimesSync(path.join(env.cacheRoot, 'git-cache', 'git-0123abcd.json'), old, old);
        write(path.join(env.cacheRoot, 'git-cache', 'git-4567abcd.json'), '{"a":1}');
        write(path.join(env.cacheRoot, PRUNE_STAMP_FILE), '');
        expect(measureCaches(env.cacheRoot)).toEqual([['.', { files: 1, bytes: 0 }], ['git-cache', { files: 2, bytes: 9 }]]);

        const io = fakeIo();
        await runDoctor({ prune: true, environment: env }, io);
        expect(io.stdout.some(line => line.startsWith('ok    prune') && line.includes('removed 1 file (2 B)'))).toBe(true);
        expect(io.stdout).toContain('  git-cache  1 file       7 B');
        expect(fs.existsSync(path.join(env.cacheRoot, 'git-cache', 'git-0123abcd.json'))).toBe(false);
        expect(fs.existsSync(path.join(env.cacheRoot, 'git-cache', 'git-4567abcd.json'))).toBe(true);
    });

    it('writes sizes the short way', () => {
        expect(formatBytes(0)).toBe('0 B');
        expect(formatBytes(2048)).toBe('2.0 KB');
        expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB');
    });
});

describe('checkInstall, as just install-check runs it', () => {
    it('stops at a missing build', () => {
        expect(checkInstall(path.join(dir, 'none'), { binDir: env.binDir, buildVersion: () => null })).toEqual([{ kind: 'no-build', message: 'no dist/ccstatusline.js' }]);
    });

    it('finds nothing wrong with a current install', () => {
        healthyInstall();
        expect(checkInstall(env.root ?? '', { binDir: env.binDir, buildVersion: () => '1.2.3' })).toEqual([]);
    });
});
