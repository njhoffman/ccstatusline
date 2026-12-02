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

import { findSubprojectDir } from '../subproject';

describe('findSubprojectDir', () => {
    let root: string;

    const mkdir = (...parts: string[]) => {
        const dir = path.join(root, ...parts);
        fs.mkdirSync(dir, { recursive: true });
        return dir;
    };
    const touch = (...parts: string[]) => {
        fs.mkdirSync(path.join(root, ...parts.slice(0, -1)), { recursive: true });
        fs.writeFileSync(path.join(root, ...parts), '');
    };

    beforeEach(() => {
        root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-subproject-')));
    });

    afterEach(() => {
        fs.rmSync(root, { recursive: true, force: true });
    });

    it('finds a CLAUDE.md in the current directory', () => {
        touch('scripts', 'todo-progress', 'CLAUDE.md');

        expect(findSubprojectDir(mkdir('scripts', 'todo-progress'), root)).toBe(path.join(root, 'scripts', 'todo-progress'));
    });

    it('finds the nearest one from deeper inside', () => {
        touch('packages', 'api', 'CLAUDE.md');
        touch('packages', 'api', 'lib', 'CLAUDE.md');

        expect(findSubprojectDir(mkdir('packages', 'api', 'src', 'handlers'), root)).toBe(path.join(root, 'packages', 'api'));
        expect(findSubprojectDir(mkdir('packages', 'api', 'lib', 'x'), root)).toBe(path.join(root, 'packages', 'api', 'lib'));
    });

    it('counts .claude/CLAUDE.md, but not AGENTS.md', () => {
        touch('a', '.claude', 'CLAUDE.md');
        touch('b', 'AGENTS.md');

        expect(findSubprojectDir(mkdir('a'), root)).toBe(path.join(root, 'a'));
        expect(findSubprojectDir(mkdir('b'), root)).toBeNull();
    });

    it('never names the root, even when it has a CLAUDE.md', () => {
        touch('CLAUDE.md');

        expect(findSubprojectDir(root, root)).toBeNull();
        expect(findSubprojectDir(mkdir('src'), root)).toBeNull();
    });

    it('ignores a directory outside the root', () => {
        touch('elsewhere', 'CLAUDE.md');

        expect(findSubprojectDir(path.join(root, 'elsewhere'), mkdir('repo'))).toBeNull();
    });

    it('follows a symlinked current directory into the root', () => {
        touch('repo', 'tool', 'CLAUDE.md');
        const link = path.join(root, 'link');
        fs.symlinkSync(path.join(root, 'repo', 'tool'), link);

        expect(findSubprojectDir(link, path.join(root, 'repo'))).toBe(path.join(root, 'repo', 'tool'));
    });
});
