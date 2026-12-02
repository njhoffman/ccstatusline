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
    let cachePath: string;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-turn-cost-'));
        cachePath = path.join(dir, 'turn-costs.json');
    });

    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });

    function update(promptId: string | null, count: number, sessionCost: number, sessionId = 's1') {
        return updateTurnCost({ sessionId, turns: { count, lastPromptId: promptId }, sessionCost, cachePath, now: 1000 });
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

    it('shows only the average before any prompt', () => {
        expect(update(null, 0, 0)).toEqual({ turnCost: null, averageCost: null });
        expect(fs.existsSync(cachePath)).toBe(false);
    });

    it('starts over from a cache it cannot read', () => {
        fs.writeFileSync(cachePath, '{"version": 1, "sess');

        expect(update('p1', 1, 0.2).turnCost).toBe(0.2);
        expect(JSON.parse(fs.readFileSync(cachePath, 'utf8'))).toEqual({
            version: 1,
            sessions: { s1: { promptId: 'p1', cost: 0.2, previousEnd: 0, updatedAt: 1000 } }
        });
    });

    it('keeps the 50 most recently updated sessions', () => {
        for (let index = 0; index < 52; index++) {
            updateTurnCost({ sessionId: `s${index}`, turns: { count: 1, lastPromptId: 'p' }, sessionCost: 1, cachePath, now: index });
        }

        const sessions = Object.keys((JSON.parse(fs.readFileSync(cachePath, 'utf8')) as { sessions: object }).sessions);
        expect(sessions).toHaveLength(50);
        expect(sessions).not.toContain('s0');
        expect(sessions).not.toContain('s1');
    });
});
