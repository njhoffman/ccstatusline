// Benchmarks the built status line (dist/) the way Claude Code runs it: one
// Node process per draw. It reports what a process costs (Node and the bundle
// starting, a first draw with cold caches, draws back to back) and what that
// comes to at each refresh interval, and where each draw's time goes, phase by
// phase and widget by widget, from the profiles CCSTATUSLINE_PROFILE writes.
//
//   bun run bench [--runs N] [--intervals 1,2,5,10] [--samples N] [--config FILE] [--transcript FILE]
//
// It renders the widgets of your settings (a copy, so a migration never
// rewrites them) in your real HOME, so caches, credentials and git behave as
// they do live, under a session id of its own. The report is Markdown on stdout.

import {
    spawn,
    spawnSync
} from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import type { RenderProfile } from '../src/utils/profile';

interface Options {
    runs: number;
    intervals: number[];
    samples: number;
    config: string;
    transcript: string | null;
}

function parseOptions(argv: string[]): Options {
    const value = (flag: string) => {
        const index = argv.indexOf(flag);
        return index === -1 ? undefined : argv[index + 1];
    };
    return {
        runs: Number(value('--runs') ?? 20),
        intervals: (value('--intervals') ?? '1,2,5,10').split(',').map(Number).filter(n => n > 0),
        samples: Number(value('--samples') ?? 8),
        config: value('--config') ?? path.join(os.homedir(), '.config', 'ccstatusline', 'settings.json'),
        transcript: value('--transcript') ?? null
    };
}

const ROOT = path.resolve(import.meta.dir, '..');
const ENTRY = path.join(ROOT, 'dist', 'ccstatusline.js');
const CLIENT = path.join(ROOT, 'dist', 'ccstatusline-client');

interface Run {
    wallMs: number;
    cpuMs: number;
    profile: RenderProfile | null;
}

function median(values: number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    if (sorted.length === 0) {
        return 0;
    }
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[middle] ?? 0 : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

function percentile(values: number[], p: number): number {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0;
}

const ms = (value: number) => `${value.toFixed(value < 10 ? 1 : 0)} ms`;

// One process, timed by GNU time: wall clock and CPU (user + system)
function runOnce(args: string[], input: string | null, profileFile: string | null, work: string, command = ['node', ENTRY], extraEnv: Record<string, string> = {}): Run {
    const timeFile = path.join(work, 'time');
    const before = profileFile && fs.existsSync(profileFile) ? fs.readFileSync(profileFile, 'utf8').length : 0;
    const result = spawnSync('/usr/bin/time', ['-f', '%e %U %S', '-o', timeFile, ...command, ...args], {
        input: input ?? undefined,
        env: { ...process.env, ...(profileFile ? { CCSTATUSLINE_PROFILE: profileFile } : {}), COLUMNS: '200', ...extraEnv },
        encoding: 'utf8'
    });
    if (result.status !== 0) {
        throw new Error(`ccstatusline exited ${result.status}: ${result.stderr}`);
    }
    const [wall, user, system] = fs.readFileSync(timeFile, 'utf8').trim().split(/\s+/).map(Number);
    let profile: RenderProfile | null = null;
    if (profileFile && fs.existsSync(profileFile)) {
        const added = fs.readFileSync(profileFile, 'utf8').slice(before).trim();
        profile = added ? JSON.parse(added.split('\n').pop() ?? 'null') as RenderProfile : null;
    }
    return { wallMs: (wall ?? 0) * 1000, cpuMs: ((user ?? 0) + (system ?? 0)) * 1000, profile };
}

function latestTranscript(): string | null {
    const projects = path.join(os.homedir(), '.claude', 'projects', ROOT.replace(/[/.]/g, '-'));
    try {
        const files = fs.readdirSync(projects)
            .filter(name => name.endsWith('.jsonl'))
            .map(name => path.join(projects, name))
            .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
        return files[0] ?? null;
    } catch {
        return null;
    }
}

function payload(sessionId: string, transcript: string | null): string {
    const example = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'payload.example.json'), 'utf8')) as Record<string, unknown>;
    return JSON.stringify({
        ...example,
        session_id: sessionId,
        transcript_path: transcript ?? '/nonexistent.jsonl',
        cwd: ROOT,
        workspace: { current_dir: ROOT, project_dir: ROOT, added_dirs: [] }
    });
}

// CPU a process has used so far, from /proc (Linux), in ms
function processCpuMs(pid: number): number | null {
    try {
        const fields = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1]?.split(' ') ?? [];
        const ticks = Number(fields[11]) + Number(fields[12]);
        const hertz = Number(spawnSync('getconf', ['CLK_TCK'], { encoding: 'utf8' }).stdout.trim()) || 100;
        return Number.isFinite(ticks) ? ticks * 1000 / hertz : null;
    } catch {
        return null;
    }
}

interface ServedRuns {
    client: Run[];
    serverCpuMs: number | null;
}

// Draws through ccstatusline-client and a render server of the bench's own
function drawThroughServer(configArgs: string[], input: string, work: string, runs: number): ServedRuns | null {
    if (!fs.existsSync(CLIENT) || spawnSync('sh', ['-c', 'command -v socat'], { encoding: 'utf8' }).status !== 0) {
        return null;
    }
    const socket = path.join(work, 'render', 'server.sock');
    const env = { CCSTATUSLINE_SOCKET: socket };
    const server = spawn('node', [ENTRY, '--serve'], { env: { ...process.env, ...env }, stdio: 'ignore' });
    try {
        const deadline = Date.now() + 10_000;
        while (!fs.existsSync(socket) && Date.now() < deadline) {
            sleep(0.05);
        }
        const draw = () => runOnce(configArgs, input, null, work, ['sh', CLIENT], env);
        // The first draw warms the server's caches, as the second draw of a process would
        draw();
        const before = server.pid === undefined ? null : processCpuMs(server.pid);
        const client = Array.from({ length: runs }, draw);
        const after = server.pid === undefined ? null : processCpuMs(server.pid);
        return { client, serverCpuMs: before === null || after === null ? null : (after - before) / runs };
    } finally {
        server.kill();
    }
}

function sleep(seconds: number): void {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, seconds * 1000);
}

function main(): void {
    const options = parseOptions(process.argv.slice(2));
    if (!fs.existsSync(ENTRY)) {
        throw new Error('dist/ccstatusline.js is missing: run bun run build first');
    }
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-bench-'));
    const config = path.join(work, 'settings.json');
    fs.copyFileSync(options.config, config);
    const transcript = options.transcript ?? latestTranscript();
    const sessionId = `bench-${process.pid}-${Date.now()}`;
    const input = payload(sessionId, transcript);
    const profileFile = path.join(work, 'profile.jsonl');
    const render = () => runOnce(['--config', config], input, profileFile, work);
    const log = (text: string) => { process.stderr.write(`${text}\n`); };

    log(`startup: ${options.runs} runs of --version`);
    const startup = Array.from({ length: options.runs }, () => runOnce(['--version'], null, null, work));
    log('first draw (cold session caches)');
    const cold = render();
    log(`back to back: ${options.runs} draws`);
    const warm = Array.from({ length: options.runs }, render);
    // Every widget on an hour's refresh interval: after one draw, each shows
    // its last output, and a draw is starting and loading what widgets need
    const reuseConfig = path.join(work, 'settings-reuse.json');
    fs.writeFileSync(reuseConfig, JSON.stringify({ ...(JSON.parse(fs.readFileSync(config, 'utf8')) as Record<string, unknown>), refreshSeconds: 3600 }));
    const reuseInput = payload(`${sessionId}-reuse`, transcript);
    const reuseRender = () => runOnce(['--config', reuseConfig], reuseInput, profileFile, work);
    log(`every widget reusing its output: ${options.runs} draws`);
    reuseRender();
    const reused = Array.from({ length: options.runs }, reuseRender);
    log(`through the render server: ${options.runs} draws`);
    const served = drawThroughServer(['--config', config], input, work, options.runs);
    const spaced = new Map<number, Run[]>();
    for (const interval of options.intervals) {
        log(`every ${interval}s: ${options.samples} draws`);
        const runs: Run[] = [];
        for (let i = 0; i < options.samples; i++) {
            sleep(interval);
            runs.push(render());
        }
        spaced.set(interval, runs);
    }

    const cpus = os.cpus();
    const nodeVersion = spawnSync('node', ['--version'], { encoding: 'utf8' }).stdout.trim();
    const version = spawnSync('node', [ENTRY, '--version'], { encoding: 'utf8' }).stdout.trim();
    const lines: string[] = [];
    const out = (text = '') => { lines.push(text); };

    out(`## ${new Date().toISOString().slice(0, 10)}: ccstatusline ${version}`);
    out();
    out(`${cpus[0]?.model ?? 'unknown CPU'} (${cpus.length} threads), Node ${nodeVersion}, ${os.platform()} ${os.release()}. `
        + `${options.runs} runs a scenario, ${options.samples} draws an interval; transcript ${transcript ? `${(fs.statSync(transcript).size / 1e6).toFixed(1)} MB` : 'none'}.`);
    out();
    out('### What a process costs');
    out();
    out('| Scenario | Wall (median) | CPU (median) | CPU (p90) | Reaching main |');
    out('| --- | --- | --- | --- | --- |');
    const row = (name: string, runs: Run[]) => {
        const boots = runs.map(run => run.profile?.boot).filter((value): value is number => value !== undefined);
        out(`| ${name} | ${ms(median(runs.map(run => run.wallMs)))} | ${ms(median(runs.map(run => run.cpuMs)))} | ${ms(percentile(runs.map(run => run.cpuMs), 90))} | ${boots.length ? ms(median(boots)) : '-'} |`);
    };
    row('`--version` (Node and the bundle starting)', startup);
    row('First draw, cold session caches', [cold]);
    row('Draws back to back', warm);
    row('Draws back to back, every widget reusing its output', reused);
    for (const [interval, runs] of spaced) {
        row(`A draw every ${interval}s`, runs);
    }
    out();
    out('### What a refresh interval costs');
    out();
    out('CPU per draw at that interval, times the draws a minute; one open session.');
    out();
    out('| Refresh interval | CPU a draw | CPU a minute | One core |');
    out('| --- | --- | --- | --- |');
    for (const [interval, runs] of spaced) {
        const cpu = median(runs.map(run => run.cpuMs));
        const perMinute = cpu * (60 / interval) / 1000;
        out(`| ${interval}s | ${ms(cpu)} | ${perMinute.toFixed(1)} s | ${(cpu / (interval * 10)).toFixed(1)}% |`);
    }

    out();
    out('### Through the render server');
    out();
    if (served) {
        const clientCpu = median(served.client.map(run => run.cpuMs));
        const directCpu = median(warm.map(run => run.cpuMs));
        out('Draws back to back through `ccstatusline-client`: the client\'s own processes (sh, socat), and the server\'s CPU per draw.');
        out();
        out('| | Wall (median) | CPU a draw | One core at 1s |');
        out('| --- | --- | --- | --- |');
        out(`| A new process each draw | ${ms(median(warm.map(run => run.wallMs)))} | ${ms(directCpu)} | ${(directCpu / 10).toFixed(1)}% |`);
        if (served.serverCpuMs === null) {
            out(`| ccstatusline-client (server CPU not measured) | ${ms(median(served.client.map(run => run.wallMs)))} | ${ms(clientCpu)} + ? | - |`);
        } else {
            const total = clientCpu + served.serverCpuMs;
            out(`| ccstatusline-client and the server | ${ms(median(served.client.map(run => run.wallMs)))} | ${ms(clientCpu)} + ${ms(served.serverCpuMs)} = ${ms(total)} | ${(total / 10).toFixed(1)}% |`);
        }
    } else {
        out('Not measured: needs dist/ccstatusline-client and socat.');
    }

    const profiles = [...warm, ...[...spaced.values()].flat()].map(run => run.profile).filter((p): p is RenderProfile => p !== null);
    const reusedProfiles = reused.map(run => run.profile).filter((p): p is RenderProfile => p !== null);
    out();
    out('### Widgets reusing their output');
    out();
    out('Draws back to back with every widget on an hour\'s refresh interval (refreshSeconds 3600), so each shows its last output; '
        + 'what is left is Node starting and the data every draw loads before any widget renders.');
    out();
    out('| Phase | Every widget renders | Every widget reuses |');
    out('| --- | --- | --- |');
    const warmProfiles = warm.map(run => run.profile).filter((p): p is RenderProfile => p !== null);
    out(`| Reaching main (Node, bundle) | ${ms(median(warmProfiles.map(p => p.boot)))} | ${ms(median(reusedProfiles.map(p => p.boot)))} |`);
    for (const name of [...new Set([...warmProfiles, ...reusedProfiles].flatMap(p => Object.keys(p.phases)))]) {
        out(`| ${name} | ${ms(median(warmProfiles.map(p => p.phases[name] ?? 0)))} | ${ms(median(reusedProfiles.map(p => p.phases[name] ?? 0)))} |`);
    }
    out(`| Total to the last line | ${ms(median(warmProfiles.map(p => p.total)))} | ${ms(median(reusedProfiles.map(p => p.total)))} |`);
    out(`| CPU a draw | ${ms(median(warm.map(run => run.cpuMs)))} | ${ms(median(reused.map(run => run.cpuMs)))} |`);
    out();
    out('### Where a draw\'s time goes');
    out();
    out('Medians over the draws after the first; the first draw\'s in the last column.');
    out();
    out('| Phase | Median | First draw |');
    out('| --- | --- | --- |');
    out(`| Reaching main (Node, bundle) | ${ms(median(profiles.map(p => p.boot)))} | ${cold.profile ? ms(cold.profile.boot) : '-'} |`);
    const phaseNames = [...new Set(profiles.flatMap(p => Object.keys(p.phases)))];
    for (const name of phaseNames) {
        out(`| ${name} | ${ms(median(profiles.map(p => p.phases[name] ?? 0)))} | ${cold.profile ? ms(cold.profile.phases[name] ?? 0) : '-'} |`);
    }
    out(`| Total to the last line | ${ms(median(profiles.map(p => p.total)))} | ${cold.profile ? ms(cold.profile.total) : '-'} |`);

    out();
    out('### Widgets');
    out();
    out('Each widget\'s render (data the whole draw shares, such as the transcript scan and usage, is in the data phase). Slowest first.');
    out();
    out('| Widget | Median | p90 | Max | First draw |');
    out('| --- | --- | --- | --- | --- |');
    const byWidget = new Map<string, number[]>();
    for (const profile of profiles) {
        for (const widget of profile.widgets) {
            const key = `${widget.type}\u0000${widget.id}`;
            byWidget.set(key, [...(byWidget.get(key) ?? []), widget.ms]);
        }
    }
    const coldWidgets = new Map((cold.profile?.widgets ?? []).map(widget => [`${widget.type}\u0000${widget.id}`, widget.ms]));
    const rows = [...byWidget.entries()].sort((a, b) => median(b[1]) - median(a[1]));
    for (const [key, values] of rows) {
        const [type] = key.split('\u0000');
        const first = coldWidgets.get(key);
        out(`| ${type} | ${ms(median(values))} | ${ms(percentile(values, 90))} | ${ms(Math.max(...values))} | ${first === undefined ? '-' : ms(first)} |`);
    }

    fs.rmSync(work, { recursive: true, force: true });
    process.stdout.write(`${lines.join('\n')}\n`);
}

main();
