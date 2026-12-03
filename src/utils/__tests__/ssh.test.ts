import {
    describe,
    expect,
    it,
    vi
} from 'vitest';

import {
    getSshConnection,
    type SshDeps
} from '../ssh';

const CONNECTION = '203.0.113.7 51234 10.0.0.2 22';

function makeDeps(env: NodeJS.ProcessEnv, tmuxOutput?: string | Error): Partial<SshDeps> & { exec: ReturnType<typeof vi.fn> } {
    // A tmux query answers null where tmux fails
    const exec = vi.fn((_args: string[]): string | null => {
        if (tmuxOutput === undefined) {
            throw new Error('tmux should not run');
        }
        return tmuxOutput instanceof Error ? null : tmuxOutput;
    });
    return {
        env,
        tmux: exec as unknown as SshDeps['tmux'],
        hostname: () => 'devbox.example.com',
        username: () => 'alice',
        exec
    };
}

describe('getSshConnection', () => {
    describe('outside tmux', () => {
        it('is null for a local session', () => {
            expect(getSshConnection(makeDeps({}))).toBeNull();
        });

        it('reads the client from SSH_CONNECTION and shortens the hostname', () => {
            expect(getSshConnection(makeDeps({ SSH_CONNECTION: CONNECTION }))).toEqual({
                clientIp: '203.0.113.7',
                host: 'devbox',
                user: 'alice'
            });
        });

        it('falls back to SSH_CLIENT', () => {
            expect(getSshConnection(makeDeps({ SSH_CLIENT: '198.51.100.4 40000 22' }))?.clientIp).toBe('198.51.100.4');
        });

        it('counts SSH_TTY alone as SSH with no known client', () => {
            expect(getSshConnection(makeDeps({ SSH_TTY: '/dev/pts/3' }))).toEqual({
                clientIp: null,
                host: 'devbox',
                user: 'alice'
            });
        });

        it('falls through an empty SSH_CONNECTION to SSH_CLIENT', () => {
            expect(getSshConnection(makeDeps({ SSH_CONNECTION: '', SSH_CLIENT: '198.51.100.4 40000 22' }))?.clientIp).toBe('198.51.100.4');
        });

        it('ignores blank variables', () => {
            expect(getSshConnection(makeDeps({ SSH_CONNECTION: '  ', SSH_TTY: '' }))).toBeNull();
        });

        it('takes the user from the environment when the user database fails', () => {
            const deps = makeDeps({ SSH_CONNECTION: CONNECTION, USER: 'bob' });
            deps.username = () => { throw new Error('no passwd entry'); };
            expect(getSshConnection(deps)?.user).toBe('bob');
        });
    });

    describe('inside tmux', () => {
        const TMUX_ENV = { TMUX: '/tmp/tmux-1000/default,123,0', TMUX_PANE: '%7' };

        it('asks the pane\'s session for SSH_CONNECTION', () => {
            const deps = makeDeps(TMUX_ENV, `SSH_CONNECTION=${CONNECTION}\n`);
            expect(getSshConnection(deps)?.clientIp).toBe('203.0.113.7');
            expect(deps.exec.mock.calls[0]?.[0]).toEqual(['show-environment', '-t', '%7', 'SSH_CONNECTION']);
        });

        it('trusts the session over a stale pane environment after a local attach', () => {
            const deps = makeDeps({ ...TMUX_ENV, SSH_CONNECTION: CONNECTION, SSH_TTY: '/dev/pts/3' }, '-SSH_CONNECTION\n');
            expect(getSshConnection(deps)).toBeNull();
        });

        it('reports SSH after an attach over SSH from a session started locally', () => {
            const deps = makeDeps(TMUX_ENV, 'SSH_CONNECTION=192.0.2.9 1 2 22\n');
            expect(getSshConnection(deps)?.clientIp).toBe('192.0.2.9');
        });

        it('falls back to the pane environment when tmux has no value or fails', () => {
            const unknown = makeDeps({ ...TMUX_ENV, SSH_CONNECTION: CONNECTION }, new Error('unknown variable: SSH_CONNECTION'));
            expect(getSshConnection(unknown)?.clientIp).toBe('203.0.113.7');

            const local = makeDeps(TMUX_ENV, new Error('no server running'));
            expect(getSshConnection(local)).toBeNull();
        });

        it('omits -t when TMUX_PANE is unset', () => {
            const deps = makeDeps({ TMUX: '/tmp/tmux-1000/default,123,0' }, '-SSH_CONNECTION\n');
            getSshConnection(deps);
            expect(deps.exec.mock.calls[0]?.[0]).toEqual(['show-environment', 'SSH_CONNECTION']);
        });
    });
});
