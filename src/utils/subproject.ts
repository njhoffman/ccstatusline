import * as fs from 'node:fs';
import * as path from 'node:path';

// A directory inside a repository with its own Claude Code instructions is a
// project of its own (a script folder in a dotfiles repo, a package in a
// monorepo); Git Root Dir names it after the repository.

const INSTRUCTION_FILES = ['CLAUDE.md', path.join('.claude', 'CLAUDE.md')];

function realPath(dir: string): string {
    try {
        return fs.realpathSync(dir);
    } catch {
        return path.resolve(dir);
    }
}

function hasInstructions(dir: string): boolean {
    return INSTRUCTION_FILES.some(file => fs.existsSync(path.join(dir, file)));
}

/**
 * The nearest directory from cwd up to, but not including, root that has a
 * CLAUDE.md or .claude/CLAUDE.md.
 *
 * @returns Its path, or null when cwd is the root, outside it, or no such
 * directory lies between them
 */
export function findSubprojectDir(cwd: string, root: string): string | null {
    const rootDir = realPath(root);
    let dir = realPath(cwd);
    const relative = path.relative(rootDir, dir);
    if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
        return null;
    }

    while (dir !== rootDir) {
        if (hasInstructions(dir)) {
            return dir;
        }
        const parent = path.dirname(dir);
        if (parent === dir) {
            return null;
        }
        dir = parent;
    }
    return null;
}
