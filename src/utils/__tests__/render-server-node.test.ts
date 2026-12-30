import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it
} from 'vitest';

// The built status line runs the server on Node, where a socket closes
// differently than under Bun; these run the server there.
const hasNode = (process.env.PATH ?? '').split(path.delimiter).some(dir => fs.existsSync(path.join(dir, 'node')));
const describeWithNode = hasNode ? describe : describe.skip;

const SERVER = path.resolve(import.meta.dir, '../render-server.ts');

// Serves slow draws, sends two requests, and closes the second client before
// the server gets to it, as a client that stopped waiting does. Prints the
// inputs the server drew.
const HARNESS = `
import * as fs from 'node:fs';
import * as net from 'node:net';
import { PROTOCOL, serve } from ${JSON.stringify(SERVER)};

const socketPath = process.argv[2];
const drawn = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const request = input => Buffer.from(PROTOCOL + '\\0/\\0\\0HOME=/\\0\\0' + input + '\\0');

void serve({
    socketPath,
    entryFile: null,
    idleMs: 500,
    render: async (input) => {
        drawn.push(input);
        await sleep(300);
        return { stdout: input, stderr: '', code: 0 };
    }
});
while (!fs.existsSync(socketPath)) await sleep(10);

const first = new Promise((resolve, reject) => {
    const chunks = [];
    const client = net.connect(socketPath, () => client.write(request('waits')));
    client.on('data', chunk => chunks.push(chunk));
    client.on('end', () => resolve(Buffer.concat(chunks).toString()));
    client.on('error', reject);
});
await sleep(50);
const second = net.connect(socketPath, () => second.write(request('gave up')));
second.on('error', () => {});
await sleep(50);
second.destroy();

const answer = await first;
// Time for the server to reach the second request and draw it, if it would
await sleep(500);
console.log(JSON.stringify({ answer, drawn }));
process.exit(0);
`;

// After a rebuild the server closes after an answer while two more requests
// wait. Prints what each client got by the time serve() resolved, and in all.
const REBUILT_HARNESS = `
import * as fs from 'node:fs';
import * as net from 'node:net';
import { PROTOCOL, serve } from ${JSON.stringify(SERVER)};

const [socketPath, entryFile] = process.argv.slice(2);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const request = input => Buffer.from(PROTOCOL + '\\0/\\0\\0HOME=/\\0\\0' + input + '\\0');
const answers = {};

let resolved = false;
const served = serve({
    socketPath,
    entryFile,
    render: async (input) => {
        await sleep(200);
        return { stdout: input, stderr: '', code: 0 };
    }
}).then(() => { resolved = true; });
while (!fs.existsSync(socketPath)) await sleep(10);

const send = input => new Promise((resolve) => {
    const chunks = [];
    const client = net.connect(socketPath, () => client.write(request(input)));
    client.on('data', chunk => chunks.push(chunk));
    client.on('end', () => { answers[input] = Buffer.concat(chunks).toString(); resolve(); });
    client.on('error', () => resolve());
});

const first = send('first');
await sleep(50);
// Rebuilt while the first draw renders; two more wait behind it
const later = new Date(Date.now() + 5000);
fs.utimesSync(entryFile, later, later);
const rest = [send('second'), await sleep(20), send('third')];

await served;
const atResolve = { ...answers };
await Promise.race([Promise.all([first, ...rest]), sleep(3000)]);
console.log(JSON.stringify({ atResolve, answers, resolved, socketLeft: fs.existsSync(socketPath) }));
process.exit(0);
`;

describeWithNode('serve under Node', () => {
    let dir: string;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccsl-serve-node-'));
    });

    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('skips a queued request whose client has gone', async () => {
        const entry = path.join(dir, 'harness.ts');
        fs.writeFileSync(entry, HARNESS);
        const built = await Bun.build({ entrypoints: [entry], target: 'node', format: 'esm', outdir: dir });
        expect(built.success).toBe(true);
        const output = built.outputs[0]?.path ?? '';

        // Bun's own spawn: other test files spy on node:child_process
        const run = Bun.spawnSync(['node', output, path.join(dir, 'render', 'server.sock')], { timeout: 15000 });

        expect(run.stderr.toString()).toBe('');
        const result = JSON.parse(run.stdout.toString()) as { answer: string; drawn: string[] };
        expect(result.answer).toBe('ok\nwaits');
        expect(result.drawn).toEqual(['waits']);
    }, 30000);

    it('answers every waiting request before it exits after a rebuild', async () => {
        const harness = path.join(dir, 'rebuilt-harness.ts');
        fs.writeFileSync(harness, REBUILT_HARNESS);
        const built = await Bun.build({ entrypoints: [harness], target: 'node', format: 'esm', outdir: dir });
        expect(built.success).toBe(true);
        const output = built.outputs[0]?.path ?? '';
        const entry = path.join(dir, 'ccstatusline.js');
        fs.writeFileSync(entry, 'old');

        const run = Bun.spawnSync(['node', output, path.join(dir, 'render', 'server.sock'), entry], { timeout: 15000 });

        expect(run.stderr.toString()).toBe('');
        const result = JSON.parse(run.stdout.toString()) as { atResolve: Record<string, string>; resolved: boolean; socketLeft: boolean };
        expect(result.resolved).toBe(true);
        expect(result.atResolve).toEqual({ first: 'ok\nfirst', second: 'ok\nsecond', third: 'ok\nthird' });
        expect(result.socketLeft).toBe(false);
    }, 30000);
});
