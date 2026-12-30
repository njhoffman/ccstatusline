import {
    spawn,
    spawnSync,
    type ChildProcess
} from 'node:child_process';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import {
    afterAll,
    beforeAll,
    describe,
    expect,
    it
} from 'vitest';

import { PROTOCOL } from '../utils/render-server';

// The render server must draw what a new process would. It renders request
// after request for different sessions in one process, so anything a render
// leaves in memory (a terminal width, a usage cache, a resolved PATH) shows
// up here as a difference. Each request is drawn both ways and compared.

const ROOT = path.join(import.meta.dir, '..', '..');
const BIN = path.join(ROOT, 'src', 'bin.ts');

interface Session {
    name: string;
    cwd: string;
    env: Record<string, string>;
    input: string;
}

// The branch of the repository the sessions draw in: short, so Git Branch
// never truncates it, and the same whatever branch this checkout is on
const BRANCH = 'parity-branch';

function makeRepository(repo: string): void {
    fs.mkdirSync(repo);
    const git = (...args: string[]) => {
        const result = spawnSync('git', ['-c', 'user.name=parity', '-c', 'user.email=parity@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, encoding: 'utf8' });
        if (result.status !== 0) {
            throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
        }
    };
    git('init', '-q', '-b', BRANCH);
    git('commit', '-q', '--allow-empty', '-m', 'parity');
}

function collect(child: ChildProcess, input: string): Promise<string> {
    return new Promise((resolve, reject) => {
        let stdout = '';
        child.stdout?.on('data', (chunk: Buffer) => { stdout += chunk.toString('utf8'); });
        child.on('error', reject);
        child.on('close', (code) => {
            if (code === 0) {
                resolve(stdout);
            } else {
                reject(new Error(`ccstatusline exited ${String(code)}`));
            }
        });
        child.stdin?.end(input);
    });
}

describe('the render server draws what a new process draws', () => {
    let dir: string;
    let home: string;
    let config: string;
    let socketPath: string;
    let server: ChildProcess;
    let sessions: Session[];

    beforeAll(async () => {
        dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ccsl-parity-')));
        home = path.join(dir, 'home');
        fs.mkdirSync(home);
        socketPath = path.join(dir, 'render', 'server.sock');
        config = path.join(dir, 'settings.json');
        const item = (type: string, id: string) => ({ id, type, color: 'cyan' });
        fs.writeFileSync(config, JSON.stringify({
            version: 4,
            lines: [[item('model', 'a'), item('current-working-dir', 'b'), item('git-branch', 'c'), item('terminal-width', 'd'), item('context-length', 'e')]]
        }));
        const outside = path.join(dir, 'not-a-repo');
        fs.mkdirSync(outside);
        const repo = path.join(dir, 'repo');
        makeRepository(repo);

        const env = (extra: Record<string, string>) => ({ PATH: process.env.PATH ?? '', HOME: home, ...extra });
        const payload = (model: string) => JSON.stringify({ session_id: `s-${model}`, model: { id: model, display_name: model }, cwd: repo, transcript_path: '/nonexistent.jsonl' });
        sessions = [
            { name: 'in the repository, 150 wide', cwd: repo, env: env({ COLUMNS: '150' }), input: payload('claude-opus-5-5') },
            { name: 'outside any repository, 90 wide', cwd: outside, env: env({ COLUMNS: '90' }), input: payload('claude-sonnet-5-5') }
        ];

        server = spawn(process.execPath, [BIN, '--serve'], {
            env: { PATH: process.env.PATH ?? '', HOME: home, CCSTATUSLINE_SOCKET: socketPath },
            stdio: 'ignore'
        });
        const deadline = Date.now() + 20_000;
        while (!(fs.existsSync(socketPath) && fs.statSync(socketPath).isSocket())) {
            if (Date.now() > deadline) {
                throw new Error('the render server did not start');
            }
            await new Promise(resolve => setTimeout(resolve, 50));
        }
    }, 30_000);

    afterAll(() => {
        server.kill();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    function fresh(session: Session): Promise<string> {
        return collect(spawn(process.execPath, [BIN, '--config', config], { cwd: session.cwd, env: session.env }), session.input);
    }

    function served(session: Session): Promise<string> {
        const env = Object.entries(session.env).map(([key, value]) => `${key}=${value}\0`).join('');
        const request = `${PROTOCOL}\0${session.cwd}\0${config}\0${env}\0${session.input}\0`;
        return new Promise((resolve, reject) => {
            let answer = '';
            const client = net.connect(socketPath, () => { client.write(request); });
            client.on('data', (chunk: Buffer) => { answer += chunk.toString('utf8'); });
            client.on('end', () => {
                if (answer.startsWith('ok\n')) {
                    resolve(answer.slice(3));
                } else {
                    reject(new Error(`the server answered ${JSON.stringify(answer)}`));
                }
            });
            client.on('error', reject);
        });
    }

    it('for sessions taking turns in other directories, at other widths', async () => {
        const expected = await Promise.all(sessions.map(fresh));
        // The two lines differ, or the comparison would prove little
        expect(expected[0]).not.toBe(expected[1]);
        expect(expected[0]).toContain(BRANCH);

        for (const index of [0, 1, 0, 1]) {
            const session = sessions[index];
            if (!session) {
                throw new Error('no session');
            }
            expect(await served(session), session.name).toBe(expected[index]);
        }
    }, 60_000);
});
