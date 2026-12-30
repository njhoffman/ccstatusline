import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

// Whether the local install is current: ~/.local/bin/ccstatusline links to
// this checkout's dist/ccstatusline.js, the build is there, its version is
// package.json's and no source file is newer. `just install-check` (through
// scripts/install-check.ts) and `ccstatusline doctor` both ask this, so the
// two can't disagree.

export const BUILD_FILE = path.join('dist', 'ccstatusline.js');
export const CLIENT_FILE = path.join('dist', 'ccstatusline-client');

// What a newer build input is looked for in, as `just install-check` always has
const SOURCE_INPUTS = ['src', 'package.json', 'bun.lock'];

export type InstallProblemKind = 'no-build' | 'link' | 'version' | 'newer-source';

export interface InstallProblem {
    kind: InstallProblemKind;
    message: string;
}

/** Where just install puts the commands: $XDG_BIN_HOME, else ~/.local/bin. */
export function getBinDir(env: NodeJS.ProcessEnv = process.env): string {
    const configured = env.XDG_BIN_HOME;
    return configured !== undefined && configured !== '' ? configured : path.join(os.homedir(), '.local', 'bin');
}

/** The checkout a file of it lies in: the nearest directory up whose package.json is ccstatusline's, or null. */
export function findCheckoutRoot(from: string): string | null {
    let dir = path.resolve(from);
    for (;;) {
        try {
            const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf-8')) as { name?: unknown };
            if (pkg.name === 'ccstatusline') {
                return fs.realpathSync(dir);
            }
        } catch {
            // No package.json here, or not one to read
        }
        const parent = path.dirname(dir);
        if (parent === dir) {
            return null;
        }
        dir = parent;
    }
}

/** The version in a checkout's package.json, or null. */
export function readPackageVersion(root: string): string | null {
    try {
        const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf-8')) as { version?: unknown };
        return typeof pkg.version === 'string' ? pkg.version : null;
    } catch {
        return null;
    }
}

/** The version a build prints for --version, run by this runtime; null when it prints none. */
export function readBuildVersion(build: string): string | null {
    const result = spawnSync(process.execPath, [build, '--version'], { encoding: 'utf-8', timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'] });
    const version = result.status === 0 ? result.stdout.trim() : '';
    return version === '' ? null : version;
}

/** Where a link finally points, or null when it is no link or leads nowhere. */
export function resolveLink(linkPath: string): string | null {
    try {
        return fs.realpathSync(linkPath);
    } catch {
        return null;
    }
}

/** The first file under the inputs modified after time, or null. */
function findNewerFile(root: string, inputs: string[], time: number): string | null {
    const pending = inputs.map(input => path.join(root, input));
    while (pending.length > 0) {
        const current = pending.shift() ?? '';
        let stats: fs.Stats;
        try {
            stats = fs.statSync(current);
        } catch {
            continue;
        }
        if (stats.isDirectory()) {
            try {
                pending.push(...fs.readdirSync(current).sort().map(name => path.join(current, name)));
            } catch {
                // Unreadable: nothing in it can be checked
            }
        } else if (stats.isFile() && stats.mtimeMs > time) {
            return path.relative(root, current);
        }
    }
    return null;
}

export interface InstallCheckOptions {
    binDir?: string;
    // How the build's version is read; tests pass their own
    buildVersion?: (build: string) => string | null;
}

/**
 * What keeps the local install from being current, in the order just
 * install-check reports them; empty when it is. A missing build ends the
 * check, since nothing else can be compared with it.
 */
export function checkInstall(root: string, options: InstallCheckOptions = {}): InstallProblem[] {
    const binDir = options.binDir ?? getBinDir();
    const buildVersion = options.buildVersion ?? readBuildVersion;
    const build = path.join(root, BUILD_FILE);
    let buildModified: number;
    try {
        buildModified = fs.statSync(build).mtimeMs;
    } catch {
        return [{ kind: 'no-build', message: `no ${BUILD_FILE}` }];
    }

    const problems: InstallProblem[] = [];
    const link = path.join(binDir, 'ccstatusline');
    if (resolveLink(link) !== build) {
        problems.push({ kind: 'link', message: `${link} does not link to ${BUILD_FILE}` });
    }
    const want = readPackageVersion(root);
    const have = buildVersion(build);
    if (have !== want) {
        problems.push({ kind: 'version', message: `${BUILD_FILE} is ${have ?? 'unreadable'}, package.json is ${want ?? 'unreadable'}` });
    }
    const newer = findNewerFile(root, SOURCE_INPUTS, buildModified);
    if (newer !== null) {
        problems.push({ kind: 'newer-source', message: `${newer} is newer than ${BUILD_FILE}` });
    }
    return problems;
}
