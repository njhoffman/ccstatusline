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

import { countActiveSubagents } from '../active-subagents';

describe('countActiveSubagents', () => {
    let dir: string;
    let transcriptPath: string;
    let subagents: string;
    const now = 1_800_000_000_000;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-subagents-'));
        transcriptPath = path.join(dir, 'session.jsonl');
        subagents = path.join(dir, 'session', 'subagents');
        fs.mkdirSync(subagents, { recursive: true });
    });

    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });

    function agent(id: string, meta: string, writtenAgoMs: number, transcriptAgoMs?: number): void {
        const metaPath = path.join(subagents, `agent-${id}.meta.json`);
        fs.writeFileSync(metaPath, meta);
        const metaTime = (now - writtenAgoMs) / 1000;
        fs.utimesSync(metaPath, metaTime, metaTime);
        if (transcriptAgoMs !== undefined) {
            const jsonlPath = path.join(subagents, `agent-${id}.jsonl`);
            fs.writeFileSync(jsonlPath, '{}\n');
            const time = (now - transcriptAgoMs) / 1000;
            fs.utimesSync(jsonlPath, time, time);
        }
    }

    it('counts the agents that have not finished', () => {
        agent('a', '{"agentType":"Explore"}', 1000);
        agent('b', '{"agentType":"Explore","finished":true}', 1000);
        agent('c', '{"agentType":"Plan","finished":false}', 1000);

        expect(countActiveSubagents(transcriptPath, now)).toBe(2);
    });

    it('drops an agent that has written nothing for 10 minutes', () => {
        agent('quiet', '{}', 11 * 60_000);
        agent('working', '{}', 30 * 60_000, 5_000);

        expect(countActiveSubagents(transcriptPath, now)).toBe(1);
    });

    it('reads an unreadable meta file as unfinished', () => {
        agent('partial', '{"agentType":', 1000);

        expect(countActiveSubagents(transcriptPath, now)).toBe(1);
    });

    it('also looks beside the transcript, and counts an agent once', () => {
        const flat = path.join(dir, 'subagents');
        fs.mkdirSync(flat);
        fs.writeFileSync(path.join(flat, 'agent-a.meta.json'), '{}');
        fs.writeFileSync(path.join(flat, 'agent-x.meta.json'), '{}');
        agent('a', '{}', 0);

        expect(countActiveSubagents(transcriptPath, Date.now() + 1000)).toBe(2);
    });

    it('is zero without a subagents directory', () => {
        expect(countActiveSubagents(path.join(dir, 'other.jsonl'), now)).toBe(0);
    });
});
