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

import { updateTurnCost } from '../turn-cost';

describe('updateTurnCost', () => {
    let dir: string;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-turn-cost-'));
    });

    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });

    function update(promptId: string | null, count: number, sessionCost: number, sessionId = 's1') {
        return updateTurnCost({ sessionId, turns: { count, lastPromptId: promptId }, sessionCost, cacheDir: dir });
    }

    it('counts the first turn of a session from zero', () => {
        expect(update('p1', 1, 0.3)).toEqual({ turnCost: 0.3, averageCost: 0.3 });
        expect(update('p1', 1, 0.5)).toEqual({ turnCost: 0.5, averageCost: 0.5 });
    });

    it('starts a new turn from the last total recorded for the one before', () => {
        update('p1', 1, 0.5);
        expect(update('p2', 2, 0.6).turnCost).toBeCloseTo(0.1);
        expect(update('p2', 2, 1.5)).toEqual({ turnCost: 1, averageCost: 0.75 });
        // Idle renders of the finished turn keep showing it
        expect(update('p2', 2, 1.5).turnCost).toBe(1);
    });

    it('knows nothing about a turn that began before the first render', () => {
        expect(update('p5', 5, 4)).toEqual({ turnCost: null, averageCost: 0.8 });
        expect(update('p6', 6, 4.5)).toEqual({ turnCost: 0.5, averageCost: 0.75 });
    });

    it('counts from zero when the session total starts over', () => {
        update('p1', 1, 2);
        expect(update('p2', 2, 0.25).turnCost).toBe(0.25);
    });

    it('keeps sessions apart', () => {
        update('p1', 1, 1, 'a');
        update('q1', 1, 3, 'b');

        expect(update('p2', 2, 1.5, 'a').turnCost).toBe(0.5);
        expect(update('q2', 2, 3.25, 'b').turnCost).toBe(0.25);
    });

    it('shows only the average before any prompt, and writes nothing', () => {
        expect(update(null, 0, 0)).toEqual({ turnCost: null, averageCost: null });
        expect(fs.readdirSync(dir)).toEqual([]);
    });

    it('keeps each session in its own file', () => {
        update('p1', 1, 1, 'a');
        update('q1', 1, 3, 'b');

        expect(fs.readdirSync(dir).sort()).toEqual(['a.json', 'b.json']);
        expect(JSON.parse(fs.readFileSync(path.join(dir, 'a.json'), 'utf8'))).toEqual({ version: 2, promptId: 'p1', cost: 1, previousEnd: 0, costStartTurn: 0 });
    });

    it('never takes a turn\'s recorded total back when an older render finishes late', () => {
        update('p1', 1, 1.5);
        update('p1', 1, 1.2);
        expect(update('p2', 2, 1.75).turnCost).toBe(0.25);
    });

    it('starts over from a session file it cannot read', () => {
        fs.writeFileSync(path.join(dir, 's1.json'), '{"version": 2, "prom');

        expect(update('p5', 5, 2).turnCost).toBeNull();
        expect(update('p1', 1, 0.2, 'fresh').turnCost).toBe(0.2);
    });

    it('averages over the turns since the total started again, once a drop is seen', () => {
        // 40 prompts, then a resume whose total starts from zero
        update('p1', 1, 0.1);
        update('p40', 40, 20);
        const resumed = update('p41', 41, 1.2);
        expect(resumed.turnCost).toBe(1.2);
        expect(resumed.averageCost).toBe(1.2);

        const next = update('p42', 42, 2);
        expect(next.turnCost).toBeCloseTo(0.8);
        expect(next.averageCost).toBe(1);
    });

    it('averages over every prompt when the total never drops, or its start is unknown', () => {
        update('p1', 1, 1);
        expect(update('p2', 2, 3).averageCost).toBe(1.5);

        // First seen mid-session: no start, so every prompt counts
        expect(update('p9', 9, 9, 'late').averageCost).toBe(1);
        expect(update('p10', 10, 10, 'late').averageCost).toBe(1);
    });
});
