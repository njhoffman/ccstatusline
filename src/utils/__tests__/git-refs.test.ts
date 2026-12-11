import type * as childProcess from 'node:child_process';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it
} from 'vitest';

import {
    getGitRefsFingerprint,
    isRefsOnlyGitCommand
} from '../git-refs';

// Real git, as what it writes when refs change is the point; other suites mock
// child_process globally under Bun
const require = createRequire(import.meta.url);
const { execFileSync } = require('node:child_process') as typeof childProcess;

describe('isRefsOnlyGitCommand', () => {
    it('holds for commands that read refs, not those that read the index or files', () => {
        expect(isRefsOnlyGitCommand(['rev-list', '--count', 'HEAD'])).toBe(true);
        expect(isRefsOnlyGitCommand(['tag', '--list'])).toBe(true);
        for (const command of ['status', 'diff', 'ls-files', 'config']) {
            expect(isRefsOnlyGitCommand([command])).toBe(false);
        }
        expect(isRefsOnlyGitCommand([])).toBe(false);
    });
});

describe.skipIf(process.platform === 'win32')('getGitRefsFingerprint', () => {
    let root = '';
    let repo = '';

    function git(cwd: string, ...args: string[]): string {
        const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
        return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, env, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }).trim();
    }

    const commit = (cwd: string) => git(cwd, 'commit', '-q', '--allow-empty', '-m', 'c');
    const fingerprint = (dir = path.join(repo, '.git')) => getGitRefsFingerprint(dir, {});

    beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-git-refs-'));
        const remote = path.join(root, 'remote.git');
        repo = path.join(root, 'repo');
        git(root, 'init', '-q', '--bare', remote);
        git(root, 'init', '-q', '-b', 'main', repo);
        commit(repo);
        git(repo, 'remote', 'add', 'origin', remote);
        git(repo, 'push', '-q', '-u', 'origin', 'main');
    });

    afterEach(() => {
        fs.rmSync(root, { recursive: true, force: true });
    });

    it('holds still while only files and the index change', () => {
        const before = fingerprint();
        expect(before).not.toBeNull();
        fs.writeFileSync(path.join(repo, 'file'), 'x');
        git(repo, 'add', 'file');
        git(repo, 'status');
        expect(fingerprint()).toBe(before);
    });

    it('changes with a commit, push, tag, branch, switch, pack and config change', () => {
        const steps: (() => void)[] = [
            () => commit(repo),
            () => git(repo, 'push', '-q'),
            () => git(repo, 'tag', 'v1'),
            () => git(repo, 'branch', 'feature/deep/name'),
            () => git(repo, 'branch', '-f', 'feature/deep/name', 'HEAD~1'),
            () => git(repo, 'switch', '-q', 'feature/deep/name'),
            () => git(repo, 'pack-refs', '--all'),
            () => git(repo, 'tag', '-d', 'v1'),
            () => git(repo, 'branch', '-q', '--set-upstream-to=origin/main'),
            () => git(repo, 'switch', '-q', '--detach')
        ];
        let last = fingerprint();
        for (const [index, step] of steps.entries()) {
            step();
            const now = fingerprint();
            expect(now, `step ${index}`).not.toBe(last);
            expect(now, `step ${index}`).not.toBeNull();
            last = now;
        }
    });

    it('follows a linked worktree\'s own HEAD and the shared refs', () => {
        const worktree = path.join(root, 'worktree');
        git(repo, 'worktree', 'add', '-q', '-b', 'side', worktree);
        const gitDir = path.join(repo, '.git', 'worktrees', 'worktree');
        const before = fingerprint(gitDir);
        expect(before).not.toBeNull();
        commit(worktree);
        const committed = fingerprint(gitDir);
        expect(committed).not.toBe(before);
        git(worktree, 'switch', '-q', '--detach');
        const detached = fingerprint(gitDir);
        expect(detached).not.toBe(committed);
        git(repo, 'tag', 'v2');
        expect(fingerprint(gitDir)).not.toBe(detached);
    });

    it('is null when git may read another repository, or the refs cannot be followed', () => {
        const gitDir = path.join(repo, '.git');
        expect(getGitRefsFingerprint(gitDir, { GIT_DIR: '/elsewhere' })).toBeNull();
        expect(fingerprint(path.join(root, 'missing'))).toBeNull();
        fs.symlinkSync(root, path.join(gitDir, 'refs', 'linked'));
        expect(fingerprint()).toBeNull();
    });
});
