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
import { InstallMenu } from '../InstallMenu';

const ALL_AVAILABLE = {
    npm: true,
    npx: true,
    bun: true,
    bunx: true
};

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

function createMockStdin(): NodeJS.ReadStream {
    return new MockTtyStream() as unknown as NodeJS.ReadStream;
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
            return stripAnsi(chunks.join(''));
        }
    });
}

describe('InstallMenu', () => {
    it('offers only the local install in this fork', async () => {
        const stdin = createMockStdin();
        const stdout = createMockStdout();
        const stderr = createMockStdout();
        const onSelect = vi.fn();
        const instance = render(
            React.createElement(InstallMenu, {
                commandAvailability: ALL_AVAILABLE,
                currentVersion: '2.41.2',
                existingStatusLine: null,
                onSelect,
                onCancel: vi.fn()
            }),
            {
                stdin,
                stdout,
                stderr,
                debug: true,
                exitOnCtrlC: false,
                patchConsole: false
            }
        );

        try {
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('Use existing local install');
            });
            const output = stdout.getOutput();
            expect(output).not.toContain('Pinned global install');
            expect(output).not.toContain('Auto-update');

            stdin.write('\r');
            await waitFor(() => {
                expect(onSelect).toHaveBeenCalledTimes(1);
            });
            expect(onSelect.mock.calls[0]?.[0]).toMatchObject({ updateStyle: 'local', metadata: { method: 'self-managed' } });
        } finally {
            instance.unmount();
            instance.cleanup();
            stdin.destroy();
            stdout.destroy();
            stderr.destroy();
        }
    });

    it('calls onCancel when escape is pressed', async () => {
        const stdin = createMockStdin();
        const stdout = createMockStdout();
        const stderr = createMockStdout();
        const onCancel = vi.fn();
        const instance = render(
            React.createElement(InstallMenu, {
                npmInstalls: true,
                commandAvailability: ALL_AVAILABLE,
                currentVersion: '2.2.13',
                existingStatusLine: null,
                onSelect: vi.fn(),
                onCancel
            }),
            {
                stdin,
                stdout,
                stderr,
                debug: true,
                exitOnCtrlC: false,
                patchConsole: false
            }
        );

        try {
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('Select update style');
            });

            stdin.write('\u001B');
            await waitFor(() => {
                expect(onCancel).toHaveBeenCalledTimes(1);
            });
        } finally {
            instance.unmount();
            instance.cleanup();
            stdin.destroy();
            stdout.destroy();
            stderr.destroy();
        }
    });

    it('renders both update styles without a recommendation label', async () => {
        const stdin = createMockStdin();
        const stdout = createMockStdout();
        const stderr = createMockStdout();
        const instance = render(
            React.createElement(InstallMenu, {
                npmInstalls: true,
                commandAvailability: ALL_AVAILABLE,
                currentVersion: '2.2.13',
                existingStatusLine: null,
                onSelect: vi.fn(),
                onCancel: vi.fn()
            }),
            {
                stdin,
                stdout,
                stderr,
                debug: true,
                exitOnCtrlC: false,
                patchConsole: false
            }
        );

        try {
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('Auto-update');
                expect(stdout.getOutput()).toContain('Pinned global install');
            });

            expect(stdout.getOutput().toLowerCase()).not.toContain('recommended');
        } finally {
            instance.unmount();
            instance.cleanup();
            stdin.destroy();
            stdout.destroy();
            stderr.destroy();
        }
    });

    it('shows pinned global install first and selected by default', async () => {
        const stdin = createMockStdin();
        const stdout = createMockStdout();
        const stderr = createMockStdout();
        const instance = render(
            React.createElement(InstallMenu, {
                npmInstalls: true,
                commandAvailability: ALL_AVAILABLE,
                currentVersion: '2.2.13',
                existingStatusLine: null,
                onSelect: vi.fn(),
                onCancel: vi.fn()
            }),
            {
                stdin,
                stdout,
                stderr,
                debug: true,
                exitOnCtrlC: false,
                patchConsole: false
            }
        );

        try {
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('▶  Pinned global install');
                expect(stdout.getOutput()).toContain('Auto-update');
            });

            const output = stdout.getOutput();
            expect(output.indexOf('Pinned global install')).toBeLessThan(output.indexOf('Auto-update'));
            expect(output).not.toContain('▶  Auto-update');
        } finally {
            instance.unmount();
            instance.cleanup();
            stdin.destroy();
            stdout.destroy();
            stderr.destroy();
        }
    });

    it('shows unavailable package managers as disabled in step two', async () => {
        const stdin = createMockStdin();
        const stdout = createMockStdout();
        const stderr = createMockStdout();
        const instance = render(
            React.createElement(InstallMenu, {
                npmInstalls: true,
                commandAvailability: {
                    npm: true,
                    npx: false,
                    bun: true,
                    bunx: false
                },
                currentVersion: '2.2.13',
                existingStatusLine: null,
                onSelect: vi.fn(),
                onCancel: vi.fn()
            }),
            {
                stdin,
                stdout,
                stderr,
                debug: true,
                exitOnCtrlC: false,
                patchConsole: false
            }
        );

        try {
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('Select update style');
            });
            stdin.write('\r');
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('npm install -g ccstatusline@2.2.13');
                expect(stdout.getOutput()).toContain('bun add -g ccstatusline@2.2.13');
            });

            const output = stdout.getOutput();
            expect(output).not.toContain('(npm not installed)');
            expect(output).not.toContain('(bun not installed)');
        } finally {
            instance.unmount();
            instance.cleanup();
            stdin.destroy();
            stdout.destroy();
            stderr.destroy();
        }
    });

    it('returns from package manager selection to update style on escape', async () => {
        const stdin = createMockStdin();
        const stdout = createMockStdout();
        const stderr = createMockStdout();
        const onCancel = vi.fn();
        const instance = render(
            React.createElement(InstallMenu, {
                npmInstalls: true,
                commandAvailability: ALL_AVAILABLE,
                currentVersion: '2.2.13',
                existingStatusLine: null,
                onSelect: vi.fn(),
                onCancel
            }),
            {
                stdin,
                stdout,
                stderr,
                debug: true,
                exitOnCtrlC: false,
                patchConsole: false
            }
        );

        try {
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('Select update style');
            });
            stdin.write('\r');
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('Select package manager');
            });

            stdout.clearOutput();
            stdin.write('\u001B');
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('Select update style');
            });

            expect(onCancel).not.toHaveBeenCalled();
        } finally {
            instance.unmount();
            instance.cleanup();
            stdin.destroy();
            stdout.destroy();
            stderr.destroy();
        }
    });

    it('lists the local install option third and selects it without a package manager step', async () => {
        const stdin = createMockStdin();
        const stdout = createMockStdout();
        const stderr = createMockStdout();
        const onSelect = vi.fn();
        const instance = render(
            React.createElement(InstallMenu, {
                npmInstalls: true,
                commandAvailability: ALL_AVAILABLE,
                localCommandAvailable: true,
                currentVersion: '2.2.13',
                existingStatusLine: null,
                onSelect,
                onCancel: vi.fn()
            }),
            {
                stdin,
                stdout,
                stderr,
                debug: true,
                exitOnCtrlC: false,
                patchConsole: false
            }
        );

        try {
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('Use existing local install');
            });

            const output = stdout.getOutput();
            expect(output.indexOf('Auto-update')).toBeLessThan(output.indexOf('Use existing local install'));
            expect(output).not.toContain('(ccstatusline not found on PATH)');

            stdin.write('\u001B[B');
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('▶  Auto-update');
            });
            stdin.write('\u001B[B');
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('▶  Use existing local install');
            });
            stdout.clearOutput();
            stdin.write('\r');
            await waitFor(() => {
                expect(onSelect).toHaveBeenCalledTimes(1);
            });

            expect(onSelect).toHaveBeenCalledWith({
                updateStyle: 'local',
                commandMode: 'global',
                displayedCommand: 'ccstatusline',
                metadata: {
                    method: 'self-managed',
                    packageManager: 'unknown'
                }
            });
            expect(stdout.getOutput()).not.toContain('Select package manager');
        } finally {
            instance.unmount();
            instance.cleanup();
            stdin.destroy();
            stdout.destroy();
            stderr.destroy();
        }
    });

    it('installs the render server\'s client for a local install when it is available', async () => {
        const stdin = createMockStdin();
        const stdout = createMockStdout();
        const stderr = createMockStdout();
        const onSelect = vi.fn();
        const instance = render(
            React.createElement(InstallMenu, {
                npmInstalls: true,
                commandAvailability: ALL_AVAILABLE,
                localCommandAvailable: true,
                clientAvailable: true,
                currentVersion: '2.2.13',
                existingStatusLine: null,
                onSelect,
                onCancel: vi.fn()
            }),
            {
                stdin,
                stdout,
                stderr,
                debug: true,
                exitOnCtrlC: false,
                patchConsole: false
            }
        );

        try {
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('Use existing local install');
            });

            const output = stdout.getOutput();
            expect(output.indexOf('Auto-update')).toBeLessThan(output.indexOf('Use existing local install'));
            expect(output).not.toContain('(ccstatusline not found on PATH)');

            stdin.write('\u001B[B');
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('▶  Auto-update');
            });
            stdin.write('\u001B[B');
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('▶  Use existing local install');
            });
            stdout.clearOutput();
            stdin.write('\r');
            await waitFor(() => {
                expect(onSelect).toHaveBeenCalledTimes(1);
            });

            expect(onSelect).toHaveBeenCalledWith({
                updateStyle: 'local',
                commandMode: 'client',
                displayedCommand: 'ccstatusline-client',
                metadata: {
                    method: 'self-managed',
                    packageManager: 'unknown'
                }
            });
            expect(stdout.getOutput()).not.toContain('Select package manager');
        } finally {
            instance.unmount();
            instance.cleanup();
            stdin.destroy();
            stdout.destroy();
            stderr.destroy();
        }
    });

    it('disables the local install option when ccstatusline is not on PATH', async () => {
        const stdin = createMockStdin();
        const stdout = createMockStdout();
        const stderr = createMockStdout();
        const onSelect = vi.fn();
        const instance = render(
            React.createElement(InstallMenu, {
                npmInstalls: true,
                commandAvailability: ALL_AVAILABLE,
                localCommandAvailable: false,
                currentVersion: '2.2.13',
                existingStatusLine: null,
                onSelect,
                onCancel: vi.fn()
            }),
            {
                stdin,
                stdout,
                stderr,
                debug: true,
                exitOnCtrlC: false,
                patchConsole: false
            }
        );

        try {
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('(ccstatusline not found on PATH)');
            });

            stdin.write('\u001B[B');
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('▶  Auto-update');
            });
            stdout.clearOutput();
            stdin.write('\u001B[B');
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('▶  ← Back');
            });

            expect(stdout.getOutput()).not.toContain('▶  Use existing local install');
            expect(onSelect).not.toHaveBeenCalled();
        } finally {
            instance.unmount();
            instance.cleanup();
            stdin.destroy();
            stdout.destroy();
            stderr.destroy();
        }
    });

    it('keeps Auto-update highlighted when going back from package manager selection', async () => {
        const stdin = createMockStdin();
        const stdout = createMockStdout();
        const stderr = createMockStdout();
        const onCancel = vi.fn();
        const instance = render(
            React.createElement(InstallMenu, {
                npmInstalls: true,
                commandAvailability: ALL_AVAILABLE,
                currentVersion: '2.2.13',
                existingStatusLine: null,
                onSelect: vi.fn(),
                onCancel
            }),
            {
                stdin,
                stdout,
                stderr,
                debug: true,
                exitOnCtrlC: false,
                patchConsole: false
            }
        );

        try {
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('▶  Pinned global install');
            });
            stdin.write('\u001B[B');
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('▶  Auto-update');
            });
            stdin.write('\r');
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('▶  npx -y ccstatusline@latest');
            });

            // Escape
            stdout.clearOutput();
            stdin.write('\u001B');
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('Select update style');
                expect(stdout.getOutput()).toContain('▶  Auto-update');
            });
            expect(stdout.getOutput()).not.toContain('▶  Pinned global install');

            // The '← Back' row
            stdin.write('\r');
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('▶  npx -y ccstatusline@latest');
            });
            stdin.write('\u001B[A');
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('▶  ← Back');
            });
            stdout.clearOutput();
            stdin.write('\r');
            await waitFor(() => {
                expect(stdout.getOutput()).toContain('Select update style');
                expect(stdout.getOutput()).toContain('▶  Auto-update');
            });
            expect(stdout.getOutput()).not.toContain('▶  Pinned global install');
            expect(onCancel).not.toHaveBeenCalled();
        } finally {
            instance.unmount();
            instance.cleanup();
            stdin.destroy();
            stdout.destroy();
            stderr.destroy();
        }
    });
});
