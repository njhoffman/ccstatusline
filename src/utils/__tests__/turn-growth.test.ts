import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
    describe,
    expect,
    it
} from 'vitest';

import { getTranscriptAnalysis } from '../jsonl-metrics';
import {
    collectTurnGrowthRecord,
    createTurnGrowthState,
    finishTurnGrowth,
    isUserPrompt,
    median
} from '../turn-growth';

type Row = Record<string, unknown>;

const prompt = (text: string, extra: Row = {}): Row => ({ type: 'user', message: { role: 'user', content: text }, ...extra });
const humanPrompt = (text: string): Row => prompt(text, { origin: { kind: 'human' } });
const toolResult = (): Row => ({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: 'ok' }] } });
const assistant = (context: number, stopReason: string | null = 'end_turn', extra: Row = {}): Row => ({
    type: 'assistant',
    message: { id: `m${context}`, stop_reason: stopReason, usage: { input_tokens: 10, cache_read_input_tokens: context - 10, output_tokens: 50 } },
    ...extra
});
const compactBoundary = (): Row => ({ type: 'system', subtype: 'compact_boundary' });

function growths(rows: Row[]): number[] {
    const state = createTurnGrowthState();
    for (const row of rows) {
        collectTurnGrowthRecord(state, row);
    }
    return finishTurnGrowth(state);
}

describe('isUserPrompt', () => {
    it.each<[string, Row]>([
        ['a plain prompt', prompt('fix the bug')],
        ['a text-block prompt', { type: 'user', message: { content: [{ type: 'text', text: 'hi' }] } }],
        ['a prompt command', prompt('<command-message>review</command-message>')],
        ['a prompt from a person', humanPrompt('go')]
    ])('counts %s', (_label, row) => {
        expect(isUserPrompt(row)).toBe(true);
    });

    it.each<[string, Row]>([
        ['a tool result', toolResult()],
        ['an assistant row', assistant(100)],
        ['a sidechain prompt', prompt('x', { isSidechain: true })],
        ['a meta row', prompt('x', { isMeta: true })],
        ['the compaction summary', prompt('This session is being continued', { isCompactSummary: true })],
        ['an interrupt marker', { type: 'user', message: { content: [{ type: 'text', text: '[Request interrupted by user]' }] } }],
        ['a local command', prompt('<command-name>/cost</command-name>')],
        ['local command output', prompt('<local-command-stdout>$1.20</local-command-stdout>')],
        ['a task notification without origin', prompt('<task-notification>\n<task-id>x</task-id>')],
        ['a task notification', prompt('done', { origin: { kind: 'task-notification' } })],
        ['a message from another session', prompt('hello', { origin: { kind: 'peer' } })]
    ])('skips %s', (_label, row) => {
        expect(isUserPrompt(row)).toBe(false);
    });
});

describe('turn growth', () => {
    it('measures each finished turn from where the turn before it ended', () => {
        expect(growths([
            prompt('one'), assistant(20000, 'tool_use'), toolResult(), assistant(25000),
            prompt('two'), assistant(28000, 'tool_use'), toolResult(), assistant(31000),
            prompt('three'), assistant(40000),
            prompt('four')
        ])).toEqual([6000, 9000]);
    });

    it('counts the newest turn once Claude has finished answering it', () => {
        const finished = [prompt('one'), assistant(10000), prompt('two'), assistant(12000)];

        expect(growths(finished)).toEqual([2000]);
        expect(growths([...finished.slice(0, 3), assistant(12000, 'tool_use')])).toEqual([]);
    });

    it('folds background events into the turn they arrive in', () => {
        expect(growths([
            humanPrompt('one'), assistant(10000),
            prompt('<task-notification>done', { origin: { kind: 'task-notification' } }), assistant(10500),
            humanPrompt('two'), assistant(15000),
            humanPrompt('three')
        ])).toEqual([4500]);
    });

    it('runs a turn interrupted before any response on into the next', () => {
        expect(growths([
            prompt('one'), assistant(10000),
            prompt('two'),
            { type: 'user', message: { content: [{ type: 'text', text: '[Request interrupted by user]' }] } },
            prompt('two again'), assistant(14000),
            prompt('three')
        ])).toEqual([4000]);
    });

    it('ignores subagent requests, API errors and requests without usage yet', () => {
        expect(growths([
            prompt('one'), assistant(10000),
            prompt('two'), assistant(90000, 'end_turn', { isSidechain: true }), assistant(50000, 'end_turn', { isApiErrorMessage: true }),
            { type: 'assistant', message: { stop_reason: 'end_turn', usage: { input_tokens: 0 } } },
            assistant(11000),
            prompt('three')
        ])).toEqual([1000]);
    });

    it('starts over at a compaction', () => {
        expect(growths([
            prompt('one'), assistant(100000), prompt('two'), assistant(150000),
            compactBoundary(), prompt('summary', { isCompactSummary: true }), assistant(20000),
            prompt('three'), assistant(30000),
            prompt('four'), assistant(36000)
        ])).toEqual([6000]);
    });
});

describe('median', () => {
    it.each<[number[], number | null]>([
        [[], null],
        [[5], 5],
        [[9, 1, 5], 5],
        [[1, 9, 5, 7], 6]
    ])('of %j is %j', (values, expected) => {
        expect(median(values)).toBe(expected);
    });
});

describe('getTranscriptAnalysis turn growth', () => {
    it('reports growths only when asked', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-turns-'));
        const transcript = path.join(dir, 'session.jsonl');
        const rows = [prompt('one'), assistant(10000), prompt('two'), assistant(13000), prompt('three'), assistant(17000)];
        fs.writeFileSync(transcript, rows.map(row => JSON.stringify(row)).join('\n'));

        try {
            expect((await getTranscriptAnalysis(transcript, { includeTurnGrowth: true })).turnGrowths).toEqual([3000, 4000]);
            expect((await getTranscriptAnalysis(transcript)).turnGrowths).toBeNull();
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
