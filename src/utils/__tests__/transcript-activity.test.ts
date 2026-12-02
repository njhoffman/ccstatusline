import {
    describe,
    expect,
    it
} from 'vitest';

import {
    collectToolUseRecord,
    collectTurnCountRecord,
    createToolCountState,
    createTurnCount,
    finishToolCounts
} from '../transcript-activity';

const prompt = (uuid: string, text = 'do it', extra: Record<string, unknown> = {}) => ({ type: 'user', uuid, message: { content: text }, ...extra });
const toolCall = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', id, name, input: {} }] },
    ...extra
});

describe('collectTurnCountRecord', () => {
    it('counts the prompts that start user turns and keeps the newest id', () => {
        const state = createTurnCount();
        for (const record of [
            prompt('p1'),
            toolCall('t1', 'Read'),
            { type: 'user', uuid: 'r1', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } },
            prompt('n1', '<task-notification>done</task-notification>'),
            prompt('peer', 'hello', { origin: { kind: 'peer' } }),
            prompt('side', 'sub', { isSidechain: true }),
            prompt('p2', 'next')
        ]) {
            collectTurnCountRecord(state, record);
        }

        expect(state).toEqual({ count: 2, lastPromptId: 'p2' });
    });

    it('names a prompt without an id by its position', () => {
        const state = createTurnCount();
        collectTurnCountRecord(state, { type: 'user', message: { content: 'hi' } });

        expect(state).toEqual({ count: 1, lastPromptId: 'prompt-1' });
    });

    it('ignores records that are not objects', () => {
        const state = createTurnCount();
        collectTurnCountRecord(state, null);

        expect(state.count).toBe(0);
    });
});

describe('collectToolUseRecord', () => {
    it('counts main-conversation tool calls by name, once per call id', () => {
        const state = createToolCountState();
        for (const record of [
            toolCall('t1', 'Read'),
            toolCall('t1', 'Read'),
            toolCall('t2', 'Read'),
            toolCall('t3', 'Edit'),
            toolCall('t4', 'Bash', { isSidechain: true }),
            toolCall('t5', 'Bash', { isApiErrorMessage: true }),
            { type: 'assistant', message: { content: [{ type: 'text', text: 'done' }] } },
            { type: 'assistant', message: { content: 'plain' } },
            { type: 'user', message: { content: [{ type: 'tool_use', id: 't6', name: 'Write' }] } }
        ]) {
            collectToolUseRecord(state, record);
        }

        expect(finishToolCounts(state)).toEqual({ Read: 2, Edit: 1 });
    });

    it('counts every call in a response with several', () => {
        const state = createToolCountState();
        collectToolUseRecord(state, {
            type: 'assistant',
            message: {
                content: [
                    { type: 'tool_use', id: 'a', name: 'Grep' },
                    { type: 'tool_use', id: 'b', name: 'Grep' },
                    { type: 'tool_use', name: 'Glob' }
                ]
            }
        });

        expect(finishToolCounts(state)).toEqual({ Grep: 2, Glob: 1 });
    });
});
