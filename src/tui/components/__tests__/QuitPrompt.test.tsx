import { render } from 'ink';
import { PassThrough } from 'node:stream';
import React from 'react';
import stripAnsi from 'strip-ansi';
import {
    describe,
    expect,
    it,
    vi
} from 'vitest';

import { waitFor } from '../../__tests__/helpers/wait-for-ink';
import {
    MAX_QUIT_CHANGE_ROWS,
    QuitPrompt,
    limitChangeRows
} from '../QuitPrompt';

class MockTtyStream extends PassThrough {
    isTTY = true;
    columns = 120;
    rows = 40;

    setRawMode() {
        return this;
    }

    ref() {
        return this;
    }

    unref() {
        return this;
    }
}

function renderPrompt(changes?: string[]) {
    const stdin = new MockTtyStream() as unknown as NodeJS.ReadStream;
    const stdout = new MockTtyStream();
    const stderr = new MockTtyStream();
    const chunks: string[] = [];
    stdout.on('data', (chunk: Buffer | string) => {
        chunks.push(chunk.toString());
    });
    const instance = render(
        React.createElement(QuitPrompt, { onSelect: vi.fn(), changes }),
        {
            stdin,
            stdout: stdout as unknown as NodeJS.WriteStream,
            stderr: stderr as unknown as NodeJS.WriteStream,
            debug: true,
            exitOnCtrlC: false,
            patchConsole: false
        }
    );
    return {
        output: () => stripAnsi(chunks.join('')),
        cleanup: () => {
            instance.unmount();
            instance.cleanup();
            stdin.destroy();
            stdout.destroy();
            stderr.destroy();
        }
    };
}

function rows(count: number): string[] {
    return Array.from({ length: count }, (_, index) => `Change ${index + 1}`);
}

describe('limitChangeRows', () => {
    it('keeps every row up to the limit', () => {
        expect(limitChangeRows(rows(3), 3)).toEqual({ shown: rows(3), hidden: 0 });
        expect(limitChangeRows([], 3)).toEqual({ shown: [], hidden: 0 });
    });

    it('gives the last row to a count of the rest past the limit', () => {
        expect(limitChangeRows(rows(5), 3)).toEqual({ shown: rows(2), hidden: 3 });
    });

    it('defaults to MAX_QUIT_CHANGE_ROWS', () => {
        expect(limitChangeRows(rows(MAX_QUIT_CHANGE_ROWS + 1)).shown).toHaveLength(MAX_QUIT_CHANGE_ROWS - 1);
    });
});

describe('QuitPrompt', () => {
    it('lists the changes above its choices', async () => {
        const prompt = renderPrompt(['Line 1: Model removed', 'Global bold: off → on']);
        try {
            await waitFor(() => {
                expect(prompt.output()).toContain('Save & Exit');
            });
            const output = prompt.output();
            expect(output).toContain('- Line 1: Model removed');
            expect(output).toContain('- Global bold: off → on');
            expect(output.indexOf('Global bold')).toBeLessThan(output.indexOf('Save & Exit'));
            expect(output).not.toContain('more');
        } finally {
            prompt.cleanup();
        }
    });

    it('caps a long list with "and N more"', async () => {
        const prompt = renderPrompt(rows(MAX_QUIT_CHANGE_ROWS + 4));
        try {
            await waitFor(() => {
                expect(prompt.output()).toContain('Save & Exit');
            });
            const output = prompt.output();
            expect(output).toContain(`- Change ${MAX_QUIT_CHANGE_ROWS - 1}\n`);
            expect(output).not.toContain(`- Change ${MAX_QUIT_CHANGE_ROWS}\n`);
            expect(output).toContain('and 5 more');
        } finally {
            prompt.cleanup();
        }
    });

    it('shows only the question without changes', async () => {
        const prompt = renderPrompt();
        try {
            await waitFor(() => {
                expect(prompt.output()).toContain('Save & Exit');
            });
            expect(prompt.output()).not.toContain('- ');
        } finally {
            prompt.cleanup();
        }
    });
});
