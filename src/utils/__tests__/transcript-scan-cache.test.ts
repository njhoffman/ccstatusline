import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as v8 from 'node:v8';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it
} from 'vitest';

import { readJsonlLinesFrom } from '../jsonl-lines';
import {
    getTranscriptAnalysis,
    type TranscriptAnalysisOptions
} from '../jsonl-metrics';
import { scanJsonlIncrementally } from '../transcript-scan-cache';

const OPTIONS: TranscriptAnalysisOptions = {
    includeSessionDuration: true,
    includeSpeedMetrics: true,
    includeSubagents: true,
    speedWindowSeconds: [0, 60],
    includeCompactionStats: true,
    includeSessionName: true,
    includeTurnGrowth: true,
    includeTurnCount: true,
    includeToolCounts: true
};

const at = (second: number) => new Date(Date.UTC(2026, 11, 2, 10, 0, second)).toISOString();

// A transcript exercising every collector: prompts, repeated response ids
// (content blocks of one call), tool calls, a sidechain, a compaction,
// an unfinished response and titles
function buildTranscript(): string[] {
    const usage = (input: number, output: number) => ({ input_tokens: input, output_tokens: output, cache_read_input_tokens: 1000, cache_creation_input_tokens: 50 });
    const lines: object[] = [
        { type: 'ai-title', aiTitle: 'Auto title' },
        { type: 'user', uuid: 'p1', timestamp: at(0), message: { role: 'user', content: 'first prompt' } },
        { type: 'assistant', timestamp: at(3), message: { id: 'm1', stop_reason: null, usage: usage(100, 5), content: [{ type: 'text', text: 'hi' }] } },
        { type: 'assistant', timestamp: at(4), message: { id: 'm1', stop_reason: 'tool_use', usage: usage(100, 40), content: [{ type: 'tool_use', id: 't1', name: 'Read' }] } },
        { type: 'user', timestamp: at(5), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } },
        { type: 'assistant', timestamp: at(8), message: { id: 'm2', stop_reason: 'tool_use', usage: usage(300, 20), content: [{ type: 'tool_use', id: 't2', name: 'mcp__srv__search' }] } },
        { type: 'assistant', isSidechain: true, timestamp: at(9), message: { id: 's1', stop_reason: 'end_turn', usage: usage(50, 10), content: [{ type: 'tool_use', id: 't9', name: 'Bash' }] } },
        { type: 'user', timestamp: at(10), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't2', content: 'ok' }] } },
        { type: 'assistant', timestamp: at(12), message: { id: 'm3', stop_reason: 'end_turn', usage: usage(500, 60), content: [{ type: 'text', text: 'done' }] } },
        { type: 'custom-title', customTitle: 'Named session' },
        { type: 'system', subtype: 'compact_boundary', timestamp: at(20), compactMetadata: { trigger: 'auto', preTokens: 2000, postTokens: 400 } },
        { type: 'user', uuid: 'p2', timestamp: at(30), message: { role: 'user', content: 'second prompt' } },
        { type: 'assistant', timestamp: at(33), message: { id: 'm4', stop_reason: 'tool_use', usage: usage(700, 30), content: [{ type: 'tool_use', id: 't3', name: 'Edit' }] } },
        { type: 'assistant', timestamp: at(34), message: { id: 'm4', stop_reason: 'tool_use', usage: usage(700, 30), content: [{ type: 'tool_use', id: 't3', name: 'Edit' }] } },
        { type: 'user', timestamp: at(35), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't3', content: 'ok' }] } },
        { type: 'user', uuid: 'p3', timestamp: at(40), message: { role: 'user', content: 'third prompt' } },
        { type: 'assistant', timestamp: at(44), message: { id: 'm5', stop_reason: null, usage: usage(900, 12), content: [{ type: 'text', text: 'working' }] } }
    ];
    return lines.map(line => JSON.stringify(line));
}

describe('readJsonlLinesFrom', () => {
    let dir: string;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-jsonl-from-'));
    });

    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('splits as the line iterator does, and reports where the complete lines end', () => {
        const file = path.join(dir, 't.jsonl');
        fs.writeFileSync(file, '﻿{"a":1}\r\n\n{"b":"日本"}\n{"c":');
        const lines: string[] = [];

        const result = readJsonlLinesFrom(file, 0, (line) => { lines.push(line); });

        expect(lines).toEqual(['{"a":1}', '{"b":"日本"}']);
        expect(result.tail).toBe('{"c":');
        expect(result.end).toBe(fs.statSync(file).size - 5);
    });

    it('resumes at an offset, and has no tail after a final newline', () => {
        const file = path.join(dir, 't.jsonl');
        fs.writeFileSync(file, '{"a":1}\n{"b":2}\n');
        const lines: string[] = [];

        expect(readJsonlLinesFrom(file, 8, (line) => { lines.push(line); })).toEqual({ end: 16, tail: null });
        expect(lines).toEqual(['{"b":2}']);
    });
});

describe('incremental transcript scan', () => {
    let dir: string;
    let cacheDir: string;
    let file: string;
    const lines = buildTranscript();

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-scan-'));
        cacheDir = path.join(dir, 'cache');
        file = path.join(dir, 'session.jsonl');
    });

    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });

    const full = async () => getTranscriptAnalysis(file, OPTIONS);
    const incremental = async () => getTranscriptAnalysis(file, { ...OPTIONS, incremental: { cacheDir } });

    it('matches a full scan after every cut, at a line end or inside a line', async () => {
        const text = `${lines.join('\n')}\n`;
        fs.writeFileSync(file, text);
        const expected = await full();
        expect(expected.toolCounts).toEqual({ Read: 1, mcp__srv__search: 1, Edit: 1 });

        const cuts = new Set<number>();
        let offset = 0;
        for (const line of lines) {
            offset += line.length + 1;
            cuts.add(offset);
            cuts.add(offset - Math.floor(line.length / 2));
        }

        for (const cut of cuts) {
            fs.rmSync(cacheDir, { recursive: true, force: true });
            fs.writeFileSync(file, text.slice(0, cut));
            const partial = await incremental();
            fs.writeFileSync(file, text.slice(0, cut));
            const partialFull = await full();
            expect({ cut, result: partial }).toEqual({ cut, result: partialFull });

            fs.appendFileSync(file, text.slice(cut));
            expect({ cut, result: await incremental() }).toEqual({ cut, result: expected });
        }
    });

    it('starts over when the file is rewritten, cut short or scanned for other widgets', async () => {
        // Before the custom title, so the automatic one names the session
        const head = lines.slice(0, 9).join('\n');
        fs.writeFileSync(file, `${head}\n`);
        expect((await incremental()).sessionName).toBe('Auto title');

        // Rewritten in place, same length: the start no longer matches what was saved
        fs.writeFileSync(file, `${head.replace('Auto title', 'Auto other')}\n`);
        expect((await incremental()).sessionName).toBe('Auto other');

        fs.writeFileSync(file, `${lines.join('\n')}\n`);
        await incremental();

        fs.writeFileSync(file, `${lines.slice(0, 5).join('\n')}\n`);
        expect(await incremental()).toEqual(await full());

        const fewer = await getTranscriptAnalysis(file, { includeToolCounts: true, incremental: { cacheDir } });
        expect(fewer.toolCounts).toEqual({ Read: 1 });
        expect(fewer.turnCount).toBeNull();
    });

    it('parses only the lines appended since the last scan', () => {
        fs.writeFileSync(file, '{"n":1}\n{"n":2}\n');
        const spec = (seen: string[]) => ({
            key: 'k',
            create: () => ({ count: 0 }),
            collect: (state: { count: number }, line: string) => {
                state.count++;
                seen.push(line);
            }
        });

        const first: string[] = [];
        expect(scanJsonlIncrementally(file, spec(first), { cacheDir }).count).toBe(2);
        fs.appendFileSync(file, '{"n":3}\n{"n":');
        const second: string[] = [];
        expect(scanJsonlIncrementally(file, spec(second), { cacheDir }).count).toBe(4);
        expect(second).toEqual(['{"n":3}', '{"n":']);

        // The unfinished line was not saved: completed, it is read once more
        fs.appendFileSync(file, '4}\n');
        const third: string[] = [];
        expect(scanJsonlIncrementally(file, spec(third), { cacheDir }).count).toBe(4);
        expect(third).toEqual(['{"n":4}']);
    });

    it('saves the requests of a long session in columns, and resumes it to the numbers of a full scan', async () => {
        // 3000 calls, each a prompt, a response in two chunks and a tool result
        const usage = { input_tokens: 100, output_tokens: 7, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
        const lines: string[] = [];
        for (let turn = 0; turn < 3000; turn++) {
            const base = Date.UTC(2026, 11, 2) + turn * 10_000;
            const time = (ms: number) => new Date(base + ms).toISOString();
            lines.push(
                JSON.stringify({ type: 'user', timestamp: time(0), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `t${turn - 1}`, content: 'ok' }] } }),
                JSON.stringify({ type: 'assistant', timestamp: time(2000), message: { id: `m${turn}`, stop_reason: null, usage, content: [{ type: 'text', text: 'a' }] } }),
                JSON.stringify({ type: 'assistant', timestamp: time(3000), message: { id: `m${turn}`, stop_reason: 'tool_use', usage, content: [{ type: 'tool_use', id: `t${turn}`, name: 'Read' }] } })
            );
        }
        const half = lines.length / 2 + 1;
        fs.writeFileSync(file, `${lines.slice(0, half).join('\n')}\n`);
        await incremental();
        fs.appendFileSync(file, `${lines.slice(half).join('\n')}\n`);

        expect(await incremental()).toEqual(await full());

        const [saved] = fs.readdirSync(cacheDir);
        const record = v8.deserialize(fs.readFileSync(path.join(cacheDir, saved ?? ''))) as { state: { speedState: Record<string, unknown>; tokenState: Record<string, unknown> } };
        expect(record.state.speedState.numbers).toBeInstanceOf(Float64Array);
        expect(record.state.speedState).not.toHaveProperty('requests');
        expect(record.state.speedState).not.toHaveProperty('requestsByMessageId');
        expect(record.state.tokenState.countedOutputs).toBeInstanceOf(Float64Array);
        expect(record.state.tokenState).not.toHaveProperty('countedOutputByMessageId');
    });

    it('writes nothing when nothing was appended', () => {
        fs.writeFileSync(file, '{"n":1}\n');
        const spec = { key: 'k', create: () => ({ count: 0 }), collect: (state: { count: number }) => { state.count++; } };
        scanJsonlIncrementally(file, spec, { cacheDir });
        const [saved] = fs.readdirSync(cacheDir);
        const savedPath = path.join(cacheDir, saved ?? '');
        fs.utimesSync(savedPath, 1, 1);

        expect(scanJsonlIncrementally(file, spec, { cacheDir }).count).toBe(1);
        expect(fs.statSync(savedPath).mtimeMs).toBe(1000);
    });
});
