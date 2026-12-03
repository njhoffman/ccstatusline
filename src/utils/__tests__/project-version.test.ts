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

import {
    findManifestVersion,
    normalizeVersion,
    parseDescribe,
    readTomlVersion,
    resolveProjectVersion,
    type ManifestVersion,
    type ProjectVersionDeps,
    type ProjectVersionRequest
} from '../project-version';

let root: string;

beforeEach(() => {
    // Real, so the dir each result names matches where tmpdir is a link (macOS)
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'project-version-')));
});

afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
});

function write(relative: string, content: string): void {
    const filePath = path.join(root, relative);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content, 'utf-8');
}

describe('normalizeVersion', () => {
    it.each([
        ['2.22.0', '2.22.0'],
        ['v2.22.0', '2.22.0'],
        ['V1.0', '1.0'],
        ['  1.0.0-rc.1+build.5\n', '1.0.0-rc.1+build.5']
    ])('accepts %j as %j', (raw, expected) => {
        expect(normalizeVersion(raw)).toBe(expected);
    });

    it.each(['', 'version', 'vnext', '1.0 beta', 'latest'])('rejects %j', (raw) => {
        expect(normalizeVersion(raw)).toBeNull();
    });
});

describe('readTomlVersion', () => {
    it('reads the named section only, skipping comments and non-string values', () => {
        const cargo = [
            '[dependencies]',
            'version = "9.9.9"',
            '',
            '[package]',
            '# version = "0.0.1"',
            'name = "demo"',
            'version = "1.4.2" # bumped',
            ''
        ].join('\n');
        expect(readTomlVersion(cargo, ['package'])).toBe('1.4.2');
    });

    it('prefers sections in the order given and skips version.workspace', () => {
        const cargo = [
            '[workspace.package]',
            'version = "3.0.0"',
            '[package]',
            'version.workspace = true'
        ].join('\n');
        expect(readTomlVersion(cargo, ['package', 'workspace.package'])).toBe('3.0.0');
    });

    it('reads poetry projects and single quotes', () => {
        expect(readTomlVersion('[tool.poetry]\nversion = \'0.5.0\'\n', ['project', 'tool.poetry'])).toBe('0.5.0');
    });

    it('reads a header followed by a comment', () => {
        expect(readTomlVersion('[package] # main crate\nversion = "1.0.0"\n', ['package'])).toBe('1.0.0');
    });

    it('does not take an array table for the section of the same name', () => {
        const toml = [
            '[package]',
            'name = "x"',
            '[[package]]',
            'version = "9.0.0"'
        ].join('\n');
        expect(readTomlVersion(toml, ['package'])).toBeNull();
        expect(readTomlVersion('[[bin]]\nname = "a"\n[package]\nversion = "2.0.0"\n', ['package'])).toBe('2.0.0');
    });

    it('is null without a version', () => {
        expect(readTomlVersion('[project]\nname = "x"\ndynamic = ["version"]\n', ['project'])).toBeNull();
    });
});

describe('findManifestVersion', () => {
    it('finds the nearest manifest walking up to the stop directory', () => {
        write('package.json', JSON.stringify({ version: '1.0.0' }));
        write('packages/app/package.json', JSON.stringify({ version: '2.0.0' }));
        fs.mkdirSync(path.join(root, 'packages/app/src/deep'), { recursive: true });
        fs.mkdirSync(path.join(root, 'docs'), { recursive: true });

        expect(findManifestVersion(path.join(root, 'packages/app/src/deep'), root))
            .toEqual({ version: '2.0.0', source: 'package.json', dir: path.join(root, 'packages/app') });
        expect(findManifestVersion(path.join(root, 'docs'), root)?.version).toBe('1.0.0');
    });

    it('walks past a manifest without a version', () => {
        write('VERSION', 'v0.3.1\n');
        write('tools/package.json', JSON.stringify({ name: 'tools', private: true }));
        expect(findManifestVersion(path.join(root, 'tools'), root))
            .toEqual({ version: '0.3.1', source: 'VERSION', dir: root });
    });

    it('does not look above the stop directory', () => {
        write('package.json', JSON.stringify({ version: '1.0.0' }));
        fs.mkdirSync(path.join(root, 'repo/sub'), { recursive: true });
        expect(findManifestVersion(path.join(root, 'repo/sub'), path.join(root, 'repo'))).toBeNull();
    });

    it('reads only the start directory when it lies outside the stop directory', () => {
        write('outside/VERSION', '4.0.0');
        write('package.json', JSON.stringify({ version: '1.0.0' }));
        fs.mkdirSync(path.join(root, 'home'), { recursive: true });
        expect(findManifestVersion(path.join(root, 'outside'), path.join(root, 'home'))?.version).toBe('4.0.0');
    });

    it('tries the manifests of one directory in order', () => {
        write('VERSION', '9.0.0');
        write('Cargo.toml', '[package]\nversion = "1.2.3"\n');
        write('pyproject.toml', '[project]\nversion = "5.0.0"\n');
        expect(findManifestVersion(root, root)?.source).toBe('Cargo.toml');

        write('package.json', JSON.stringify({ version: '0.1.0' }));
        expect(findManifestVersion(root, root)?.source).toBe('package.json');
    });

    it.each([
        ['composer.json', JSON.stringify({ version: '3.1.0' })],
        ['deno.json', JSON.stringify({ version: '3.1.0' })],
        ['version.txt', '\n3.1.0\n'],
        ['pyproject.toml', '[tool.poetry]\nversion = "3.1.0"\n']
    ])('reads %s', (file, content) => {
        write(file, content);
        expect(findManifestVersion(root, root)).toEqual({ version: '3.1.0', source: file, dir: root });
    });

    it('reads a JSON manifest saved with a byte-order mark', () => {
        write('package.json', JSON.stringify({ version: '9.9.9' }));
        write('pkg/package.json', `\uFEFF${JSON.stringify({ version: '2.0.0' })}`);
        expect(findManifestVersion(path.join(root, 'pkg'), root)?.version).toBe('2.0.0');
    });

    it('walks up to the stop directory from a cwd reached through a symlink', () => {
        write('real/package.json', JSON.stringify({ version: '1.2.3' }));
        fs.mkdirSync(path.join(root, 'real/sub'), { recursive: true });
        fs.symlinkSync(path.join(root, 'real'), path.join(root, 'link'));
        // git reports the real path for the repository root
        expect(findManifestVersion(path.join(root, 'link/sub'), fs.realpathSync(path.join(root, 'real')))?.version).toBe('1.2.3');
    });

    it('ignores malformed JSON and non-string versions', () => {
        write('package.json', '{ "version": ');
        write('composer.json', JSON.stringify({ version: 3 }));
        expect(findManifestVersion(root, root)).toBeNull();
    });
});

describe('parseDescribe', () => {
    it('splits tag, version and distance', () => {
        expect(parseDescribe('v2.22.0-3-gabc1234\n')).toEqual({ tag: 'v2.22.0', version: '2.22.0', distance: 3 });
        expect(parseDescribe('1.0.0-rc.1-0-g0123abcd')).toEqual({ tag: '1.0.0-rc.1', version: '1.0.0-rc.1', distance: 0 });
    });

    it('is null for output it does not recognize', () => {
        expect(parseDescribe('v2.22.0')).toBeNull();
        expect(parseDescribe('release-x-1-gabc')).toBeNull();
    });
});

describe('resolveProjectVersion', () => {
    const MANIFEST: ManifestVersion = { version: '2.22.0', source: 'package.json', dir: '/repo' };

    function makeDeps(options: {
        manifest?: ManifestVersion | null;
        root?: string | null;
        describe?: string | null;
        tags?: string | null;
    }): ProjectVersionDeps & { calls: string[][]; manifestStops: string[] } {
        const calls: string[][] = [];
        const manifestStops: string[] = [];
        return {
            calls,
            manifestStops,
            cwd: '/repo/src',
            home: '/home/me',
            git: (args) => {
                calls.push(args);
                if (args[0] === 'rev-parse') {
                    return options.root === undefined ? '/repo' : options.root;
                }
                if (args[0] === 'describe') {
                    return options.describe ?? null;
                }
                if (args[0] === 'tag') {
                    return options.tags ?? null;
                }
                return null;
            },
            findManifest: (_start, stop) => {
                manifestStops.push(stop);
                return options.manifest ?? null;
            }
        };
    }

    const AUTO: ProjectVersionRequest = { mode: 'auto', wantDistance: false, wantUnreleased: false };

    it('prefers the manifest and asks git only for the root', () => {
        const deps = makeDeps({ manifest: MANIFEST, describe: 'v2.21.0-5-gabc' });
        expect(resolveProjectVersion(AUTO, deps))
            .toEqual({ version: '2.22.0', source: 'package.json', distance: null, unreleased: false });
        expect(deps.calls.map(args => args[0])).toEqual(['rev-parse']);
        expect(deps.manifestStops).toEqual(['/repo']);
    });

    it('stops the manifest walk at home outside a repository', () => {
        const deps = makeDeps({ manifest: MANIFEST, root: null });
        resolveProjectVersion(AUTO, deps);
        expect(deps.manifestStops).toEqual(['/home/me']);
    });

    it('falls back to the nearest version tag', () => {
        const deps = makeDeps({ manifest: null, describe: 'v1.4.0-2-gabc' });
        expect(resolveProjectVersion(AUTO, deps))
            .toEqual({ version: '1.4.0', source: 'tag', distance: 2, unreleased: false });
        expect(deps.calls[1]).toEqual(['describe', '--tags', '--long', '--match', 'v[0-9]*', '--match', '[0-9]*']);
    });

    it('is null with neither, and never asks for tags outside a repository', () => {
        const deps = makeDeps({ manifest: null, root: null });
        expect(resolveProjectVersion(AUTO, deps)).toBeNull();
        expect(deps.calls.map(args => args[0])).toEqual(['rev-parse']);
    });

    it('honors the manifest and tag modes', () => {
        expect(resolveProjectVersion({ ...AUTO, mode: 'manifest' }, makeDeps({ manifest: null, describe: 'v1.0.0-0-gabc' }))).toBeNull();

        const tagDeps = makeDeps({ manifest: MANIFEST, describe: 'v2.21.0-4-gabc' });
        expect(resolveProjectVersion({ ...AUTO, mode: 'tag' }, tagDeps)?.version).toBe('2.21.0');
        expect(tagDeps.manifestStops).toEqual([]);
    });

    it('gives the manifest version the tag distance only when it is the tag\'s version', () => {
        const request = { ...AUTO, wantDistance: true };
        expect(resolveProjectVersion(request, makeDeps({ manifest: MANIFEST, describe: 'v2.22.0-3-gabc' }))?.distance).toBe(3);
        expect(resolveProjectVersion(request, makeDeps({ manifest: MANIFEST, describe: 'v2.21.0-3-gabc' }))?.distance).toBeNull();
    });

    it('marks a manifest version without a tag as unreleased', () => {
        const request = { ...AUTO, wantUnreleased: true };
        const untagged = makeDeps({ manifest: MANIFEST, tags: null });
        expect(resolveProjectVersion(request, untagged)?.unreleased).toBe(true);
        expect(untagged.calls[1]).toEqual(['tag', '--list', 'v2.22.0', '2.22.0']);

        expect(resolveProjectVersion(request, makeDeps({ manifest: MANIFEST, tags: 'v2.22.0' }))?.unreleased).toBe(false);
        expect(resolveProjectVersion(request, makeDeps({ manifest: MANIFEST, root: null }))?.unreleased).toBe(false);
    });
});
