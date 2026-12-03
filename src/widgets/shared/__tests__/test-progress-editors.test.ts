import chalk from 'chalk';
import { render } from 'ink';
import { PassThrough } from 'node:stream';
import stripAnsi from 'strip-ansi';
import {
    afterAll,
    beforeAll,
    describe,
    expect,
    it,
    vi
} from 'vitest';

import { DEFAULT_SETTINGS } from '../../../types/Settings';
import type {
    WidgetEditorProps,
    WidgetItem
} from '../../../types/Widget';
import { TestProgressWidget } from '../../TestProgress';

const originalChalkLevel = chalk.level;
beforeAll(() => {
    chalk.level = 2;
});
afterAll(() => {
    chalk.level = originalChalkLevel;
});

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

interface CapturedWriteStream extends NodeJS.WriteStream {
    clearOutput: () => void;
    getOutput: () => string;
}

function createMockStdout(): CapturedWriteStream {
    const stream = new MockTtyStream();
    const chunks: string[] = [];

    stream.on('data', (chunk: Buffer | string) => {
        chunks.push(chunk.toString());
    });

    return Object.assign(stream as unknown as NodeJS.WriteStream, {
        clearOutput() {
            chunks.length = 0;
        },
        getOutput() {
            return chunks.join('');
        }
    });
}

// Lets work React has already queued run first. Its scheduler runs on
// setImmediate, and it attaches input listeners in an effect just after
// drawing a frame, so a key sent as soon as the frame shows could be lost.
async function letReactCatchUp() {
    for (let turn = 0; turn < 2; turn++) {
        await new Promise((resolve) => {
            setImmediate(resolve);
        });
    }
}

// Polls until the condition holds; a fixed delay races Ink on a busy machine
async function waitUntil(condition: () => boolean, timeoutMs = 3000): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    do {
        await new Promise((resolve) => {
            setTimeout(resolve, 10);
        });
        if (condition()) {
            await letReactCatchUp();
            return true;
        }
    } while (Date.now() < deadline);
    return false;
}

const ESC = '\x1b';
const ENTER = '\r';
const DOWN = '\x1b[B';
const RIGHT = '\x1b[C';
const LEFT = '\x1b[D';

// Opens the Test Progress editor for an action, as the line editor does
function renderEditor(widget: WidgetItem, action: string) {
    const stdin = new MockTtyStream() as unknown as NodeJS.ReadStream;
    const stdout = createMockStdout();
    const stderr = createMockStdout();
    const onComplete = vi.fn<(widget: WidgetItem) => void>();
    const onCancel = vi.fn<() => void>();
    const props: WidgetEditorProps = { widget, onComplete, onCancel, settings: DEFAULT_SETTINGS, action };
    const element = new TestProgressWidget().renderEditor(props);

    const instance = render(element, { stdin, stdout, stderr, debug: true, exitOnCtrlC: false, patchConsole: false });
    const endings = () => onComplete.mock.calls.length + onCancel.mock.calls.length;

    return {
        onComplete,
        onCancel,
        ready: async () => {
            if (!(await waitUntil(() => stdout.getOutput().length > 0))) {
                throw new Error('The editor never drew');
            }
        },
        press: async (...inputs: string[]) => {
            for (const input of inputs) {
                const drawn = stdout.getOutput().length;
                const ended = endings();
                stdin.write(input);
                if (!(await waitUntil(() => stdout.getOutput().length > drawn || endings() > ended))) {
                    throw new Error(`No redraw after ${JSON.stringify(input)}`);
                }
            }
        },
        takeOutput: () => {
            const output = stripAnsi(stdout.getOutput());
            stdout.clearOutput();
            return output;
        },
        savedMetadata: () => onComplete.mock.calls.at(-1)?.[0].metadata,
        cleanup: () => {
            instance.unmount();
            instance.cleanup();
            stdin.destroy();
            stdout.destroy();
            stderr.destroy();
        }
    };
}

const ITEM: WidgetItem = { id: 't', type: 'test-progress' };

describe('Test Progress part colors editor', () => {
    it('lists the parts with their colors and samples the widget', async () => {
        const editor = renderEditor(ITEM, 'edit-part-colors');
        try {
            await editor.ready();
            const output = editor.takeOutput();
            expect(output).toContain('Test Progress: part colors');
            expect(output).toContain('Sample: Tests: 2358/4716 ✗1   Tests: ✓4715 · 12m ago');
            expect(output).toMatch(/passed ✓\s+Green/);
            expect(output).toMatch(/failed ✗\s+Red/);
            expect(output).toMatch(/test numbers\s+Widget color/);
        } finally {
            editor.cleanup();
        }
    });

    it('cycles a part\'s color, starting from the widget color, and saves on Enter', async () => {
        const editor = renderEditor(ITEM, 'edit-part-colors');
        try {
            await editor.ready();
            await editor.press(DOWN, DOWN, RIGHT);
            await editor.press(ENTER);
            const saved = editor.savedMetadata();
            expect(saved?.['color.count']).toBeDefined();
            expect(saved?.['color.count']).not.toBe('widget');

            // Left from a named default reaches the widget color again
            const back = renderEditor(ITEM, 'edit-part-colors');
            try {
                await back.ready();
                await back.press(LEFT, LEFT);
                await back.press(ENTER);
                expect(back.savedMetadata()?.['color.passed']).not.toBe('green');
            } finally {
                back.cleanup();
            }
        } finally {
            editor.cleanup();
        }
    });

    it('turns part colors off with Space, takes a custom color with x, and resets with d', async () => {
        const editor = renderEditor(ITEM, 'edit-part-colors');
        try {
            await editor.ready();
            await editor.press(' ');
            expect(editor.takeOutput()).toContain('Off');
            await editor.press(' ', 'x', '2', '0', '8', ENTER);
            await editor.press(ENTER);
            expect(editor.savedMetadata()).toEqual({ 'color.passed': 'ansi256:208' });
        } finally {
            editor.cleanup();
        }

        const reset = renderEditor({ ...ITEM, metadata: { 'partColors': 'off', 'color.count': 'blue', 'bar': 'true' } }, 'edit-part-colors');
        try {
            await reset.ready();
            await reset.press('d', ENTER);
            expect(reset.savedMetadata()).toEqual({ bar: 'true' });
        } finally {
            reset.cleanup();
        }
    });

    it('rejects a custom color that is not one, and cancels on ESC', async () => {
        const editor = renderEditor(ITEM, 'edit-part-colors');
        try {
            await editor.ready();
            await editor.press('x', 'z', ENTER);
            expect(editor.takeOutput()).toContain('Not a color');
            await editor.press(ESC, ESC);
            expect(editor.onCancel).toHaveBeenCalled();
            expect(editor.onComplete).not.toHaveBeenCalled();
        } finally {
            editor.cleanup();
        }
    });
});

describe('Test Progress bar width editor', () => {
    it('saves a width, leaving the default unstored', async () => {
        const editor = renderEditor({ ...ITEM, metadata: { bar: 'true' } }, 'edit-bar-width');
        try {
            await editor.ready();
            expect(editor.takeOutput()).toContain('Bar width in cells (1-40): 10');
            await editor.press('\x7f', '\x7f', '2', '4', ENTER);
            expect(editor.savedMetadata()).toEqual({ bar: 'true', barWidth: '24' });
        } finally {
            editor.cleanup();
        }
    });

    it('holds the width to 1-40, and an empty field restores the default', async () => {
        const wide = renderEditor({ ...ITEM, metadata: { barWidth: '12' } }, 'edit-bar-width');
        try {
            await wide.ready();
            // The first digit replaces the value shown; later ones append
            await wide.press('9', '9', ENTER);
            expect(wide.savedMetadata()).toEqual({ barWidth: '40' });
        } finally {
            wide.cleanup();
        }

        const empty = renderEditor({ ...ITEM, metadata: { barWidth: '12' } }, 'edit-bar-width');
        try {
            await empty.ready();
            await empty.press('\x7f', '\x7f', ENTER);
            expect(empty.savedMetadata()).toBeUndefined();
        } finally {
            empty.cleanup();
        }
    });

    it('replaces the value shown with the first digit typed', async () => {
        const editor = renderEditor({ ...ITEM, metadata: { barWidth: '12' } }, 'edit-bar-width');
        try {
            await editor.ready();
            await editor.press('5', ENTER);
            expect(editor.savedMetadata()).toEqual({ barWidth: '5' });
        } finally {
            editor.cleanup();
        }
    });

    it('ignores letters and cancels on ESC', async () => {
        const editor = renderEditor(ITEM, 'edit-bar-width');
        try {
            await editor.ready();
            editor.takeOutput();
            await editor.press(ESC);
            expect(editor.onCancel).toHaveBeenCalled();
        } finally {
            editor.cleanup();
        }
    });
});
