import * as path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it
} from 'vitest';

import {
    nodeStreamSource,
    readStdin
} from '../stdin';

const originalTimeout = process.env.CCSTATUSLINE_STDIN_TIMEOUT_MS;

function source(stream: Readable, isTTY = false) {
    return () => nodeStreamSource(Object.assign(stream, { isTTY }));
}

describe('readStdin', () => {
    beforeEach(() => {
        process.env.CCSTATUSLINE_STDIN_TIMEOUT_MS = '50';
    });

    afterEach(() => {
        if (originalTimeout === undefined) {
            delete process.env.CCSTATUSLINE_STDIN_TIMEOUT_MS;
        } else {
            process.env.CCSTATUSLINE_STDIN_TIMEOUT_MS = originalTimeout;
        }
    });

    it('returns null when the input is a terminal', async () => {
        await expect(readStdin(source(Readable.from([]), true))).resolves.toBeNull();
    });

    it('reads the payload when the writer closes the stream', async () => {
        await expect(readStdin(source(Readable.from(['{"session_id":', '"abc"}'])))).resolves.toBe('{"session_id":"abc"}');
    });

    it('resolves with what arrived when EOF never comes', async () => {
        const stream = new Readable({ read() { /* never pushes EOF */ } });
        stream.push('{"session_id":"abc"}');

        // Without the timeout this would hang and the process would outlive the render
        await expect(readStdin(source(stream))).resolves.toBe('{"session_id":"abc"}');
    });

    it('returns null when reading fails', async () => {
        const stream = new Readable({
            read() {
                this.destroy(new Error('broken pipe'));
            }
        });

        await expect(readStdin(source(stream))).resolves.toBeNull();
    });
});

// The real stdin, in a child process: under Bun, process.stdin misses input a
// parent writes in one go and closes (execFileSync's input), as Claude Code's
// hook runner and these tests' helpers do. Bun's spawn, because other test
// files mock node:child_process and the mock is not scoped to its file.
describe('readStdin on the real stdin', () => {
    const script = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'stdin.ts');
    const program = `import { readStdin } from ${JSON.stringify(script)}; const input = await readStdin(); process.stdout.write(JSON.stringify(input));`;

    it('reads input written in one go', () => {
        const result = Bun.spawnSync(['bun', '-e', program], {
            stdin: new TextEncoder().encode('{"model":{"id":"x"}}'),
            timeout: 20_000
        });

        expect(result.stdout.toString()).toBe(JSON.stringify('{"model":{"id":"x"}}'));
    });

    it('stops waiting when the writer never closes, and exits', async () => {
        const child = Bun.spawn(['bun', '-e', program], {
            env: { ...process.env, CCSTATUSLINE_STDIN_TIMEOUT_MS: '300' },
            stdin: 'pipe',
            stdout: 'pipe'
        });
        // Written, but the pipe is left open
        void child.stdin.write('{"a":1}');
        void child.stdin.flush();

        const guard = setTimeout(() => {
            child.kill();
        }, 15_000);
        const code = await child.exited;
        clearTimeout(guard);
        const stdout = await new Response(child.stdout).text();
        void child.stdin.end();

        expect(code).toBe(0);
        expect(stdout).toBe(JSON.stringify('{"a":1}'));
    }, 20_000);
});
