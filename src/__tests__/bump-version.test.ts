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
    bumpVersion,
    nextVersion,
    parseBumpArgs,
    replaceVersionFields,
    rollChangelog
} from '../../scripts/bump-version';

describe('nextVersion', () => {
    it.each([
        ['2.24.0', 'patch', '2.24.1'],
        ['2.24.3', 'minor', '2.25.0'],
        ['2.24.3', 'major', '3.0.0'],
        ['2.24.3', '9.1.0', '9.1.0']
    ])('bumps %s by %s to %s', (current, target, expected) => {
        expect(nextVersion(current, target)).toBe(expected);
    });

    it('refuses unknown levels and non-semver versions', () => {
        expect(nextVersion('2.24.0', 'huge')).toBeNull();
        expect(nextVersion('2.24.0', 'v2.25.0')).toBeNull();
        expect(nextVersion('2.24', 'patch')).toBeNull();
    });
});

describe('parseBumpArgs', () => {
    it('takes the target, with --date before or after it', () => {
        expect(parseBumpArgs(['patch'])).toEqual({ target: 'patch', date: undefined });
        expect(parseBumpArgs(['minor', '--date', '2026-12-02'])).toEqual({ target: 'minor', date: '2026-12-02' });
        expect(parseBumpArgs(['--date', '2026-12-02', '3.0.0'])).toEqual({ target: '3.0.0', date: '2026-12-02' });
    });

    it('rejects a missing target, a bad date, unknown flags and extra arguments', () => {
        expect(parseBumpArgs([])).toBeNull();
        expect(parseBumpArgs(['patch', '--date'])).toBeNull();
        expect(parseBumpArgs(['patch', '--date', 'today'])).toBeNull();
        expect(parseBumpArgs(['patch', '--force'])).toBeNull();
        expect(parseBumpArgs(['patch', 'minor'])).toBeNull();
    });
});

describe('replaceVersionFields', () => {
    it('rewrites the version fields in place, keeping the layout', () => {
        const text = '{\n  "name": "x",\n  "version": "1.0.0",\n  "tags": ["a", "b"]\n}\n';
        expect(replaceVersionFields(text, '1.1.0')).toBe(text.replace('1.0.0', '1.1.0'));
    });

    it('limits the rewrite to the first fields when asked', () => {
        const text = '{"version": "1.0.0", "nested": {"version": "0.1.0"}}';
        expect(replaceVersionFields(text, '2.0.0', 1)).toBe('{"version": "2.0.0", "nested": {"version": "0.1.0"}}');
        expect(replaceVersionFields(text, '2.0.0')).toBe('{"version": "2.0.0", "nested": {"version": "2.0.0"}}');
    });

    it('throws when the fields are missing', () => {
        expect(() => replaceVersionFields('{"name": "x"}', '1.0.0')).toThrow();
        expect(() => replaceVersionFields('{"version": "1"}', '2', 2)).toThrow();
    });
});

describe('rollChangelog', () => {
    const changelog = [
        '# Changelog',
        '',
        'Intro.',
        '',
        '## [Unreleased]',
        '',
        '### Fixed',
        '',
        '- A fix.',
        '',
        '## [1.0.0] - 2026-01-01',
        '',
        '- First.',
        ''
    ].join('\n');

    it('moves the [Unreleased] entries into the new section', () => {
        expect(rollChangelog(changelog, '1.0.1', '2026-12-02')).toBe([
            '# Changelog',
            '',
            'Intro.',
            '',
            '## [Unreleased]',
            '',
            '## [1.0.1] - 2026-12-02',
            '',
            '### Fixed',
            '',
            '- A fix.',
            '',
            '## [1.0.0] - 2026-01-01',
            '',
            '- First.',
            ''
        ].join('\n'));
    });

    it('opens an empty section when there is nothing unreleased, and works with no older sections', () => {
        expect(rollChangelog('## [Unreleased]\n', '0.1.0', '2026-12-02')).toBe('## [Unreleased]\n\n## [0.1.0] - 2026-12-02\n\n');
    });

    it('refuses a changelog without [Unreleased] or with the version already in it', () => {
        expect(() => rollChangelog('# Changelog\n', '1.0.1', '2026-12-02')).toThrow('Unreleased');
        expect(() => rollChangelog(changelog, '1.0.0', '2026-12-02')).toThrow('already');
    });
});

describe('bumpVersion', () => {
    let root: string;

    beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'bump-version-'));
        const write = (relative: string, text: string) => {
            fs.mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
            fs.writeFileSync(path.join(root, relative), text);
        };
        write('package.json', '{\n  "name": "x",\n  "version": "2.24.0"\n}\n');
        write('plugin/.claude-plugin/plugin.json', '{\n  "version": "2.24.0"\n}\n');
        write('.claude-plugin/marketplace.json', '{"metadata": {"version": "2.24.0"}, "plugins": [{"version": "2.24.0"}]}\n');
        write('CHANGELOG.md', '## [Unreleased]\n\n- Fix.\n\n## [2.24.0] - 2026-12-01\n');
    });

    afterEach(() => {
        fs.rmSync(root, { recursive: true, force: true });
    });

    const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf-8');

    it('writes every version site and rolls the changelog', () => {
        expect(bumpVersion(root, 'patch', '2026-12-02')).toEqual({ from: '2.24.0', to: '2.24.1' });
        expect(read('package.json')).toContain('"version": "2.24.1"');
        expect(read('plugin/.claude-plugin/plugin.json')).toContain('"version": "2.24.1"');
        expect(read('.claude-plugin/marketplace.json').match(/2\.24\.1/g)).toHaveLength(2);
        expect(read('CHANGELOG.md')).toBe('## [Unreleased]\n\n## [2.24.1] - 2026-12-02\n\n- Fix.\n\n## [2.24.0] - 2026-12-01\n');
    });

    it('writes nothing when a site cannot be updated', () => {
        fs.writeFileSync(path.join(root, 'plugin/.claude-plugin/plugin.json'), '{}\n');
        expect(() => bumpVersion(root, 'minor', '2026-12-02')).toThrow();
        expect(read('package.json')).toContain('"version": "2.24.0"');
        expect(read('CHANGELOG.md')).not.toContain('2.25.0');
    });

    it('refuses an unknown target', () => {
        expect(() => bumpVersion(root, 'bigger')).toThrow('patch, minor, major or X.Y.Z');
    });
});
