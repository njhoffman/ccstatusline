import {
    describe,
    expect,
    it
} from 'vitest';

import {
    CURRENT_VERSION,
    FORK_CURRENT_VERSION,
    SettingsSchema
} from '../../types/Settings';
import {
    convertLegacyForkVersion,
    describeMigrationOrigin,
    forkMigrations,
    migrateConfig,
    needsMigration
} from '../fork-migrations';
import { migrations } from '../migrations';
import { getWidget } from '../widgets';

describe('fork migration numbering', () => {
    it('keeps upstream\'s version and adds the fork\'s own', () => {
        expect(CURRENT_VERSION).toBe(4);
        expect(FORK_CURRENT_VERSION).toBe(2);
        expect(SettingsSchema.parse({})).toEqual(expect.objectContaining({ version: CURRENT_VERSION, forkVersion: FORK_CURRENT_VERSION }));
    });

    it('leaves upstream\'s migration list to upstream', () => {
        expect(migrations.at(-1)?.toVersion).toBe(CURRENT_VERSION);
        expect(migrations.map(m => m.description).join('\n')).not.toMatch(/widget style|Cache Read\/Write/i);
    });

    it('runs fork migrations from 0 up to the current fork version, one step at a time', () => {
        expect(forkMigrations.map(m => [m.fromForkVersion, m.toForkVersion])).toEqual(
            Array.from({ length: FORK_CURRENT_VERSION }, (_, index) => [index, index + 1])
        );
    });
});

describe('convertLegacyForkVersion', () => {
    it.each([
        [5, 1],
        [6, 2]
    ])('reads the fork\'s legacy version %i as upstream 4 and fork version %i', (version, forkVersion) => {
        expect(convertLegacyForkVersion({ version, lines: [] })).toEqual({ version: 4, forkVersion, lines: [] });
    });

    it.each([
        ['an upstream version', { version: 4 }],
        ['a config that already has forkVersion', { version: 5, forkVersion: 1 }],
        ['a version past the legacy range', { version: 7 }],
        ['a missing version', { lines: [] }],
        ['a non-numeric version', { version: '6' }],
        ['a non-object', 'settings']
    ])('leaves %s as it is', (_label, data) => {
        expect(convertLegacyForkVersion(data)).toBe(data);
    });
});

describe('needsMigration', () => {
    it.each([
        ['a legacy fork version 6, which only needs renumbering', { version: 6 }, true],
        ['a legacy fork version 5', { version: 5 }, true],
        ['an upstream v4 config without forkVersion', { version: 4 }, true],
        ['an upstream v3 config', { version: 3 }, true],
        ['a v1 config', { lines: [[{ type: 'model', color: 'cyan' }]] }, true],
        ['a config one fork version behind', { version: 4, forkVersion: 1 }, true],
        ['a current config', { version: 4, forkVersion: 2 }, false],
        ['a newer fork version', { version: 4, forkVersion: 9 }, false],
        ['an invalid version', { version: 'x' }, false],
        ['modern settings without a version', { lines: [[]], widgetStyle: 'bubble' }, false]
    ])('is %s -> %s', (_label, data, expected) => {
        expect(needsMigration(data)).toBe(expected);
    });
});

describe('migrateConfig', () => {
    it('renumbers a legacy version 6 config without changing anything else', () => {
        const data = { version: 6, widgetStyle: 'rainbow', lines: [[{ id: '1', type: 'cache-read', metadata: { hide: 'zero' } }]] };

        expect(migrateConfig(data)).toEqual({ ...data, version: 4, forkVersion: 2 });
    });

    it('runs only the cache widget migration on a legacy version 5 config', () => {
        const migrated = migrateConfig({ version: 5, widgetStyle: 'bubble', lines: [[{ id: '1', type: 'tokens-cache-read' }]] }) as Record<string, unknown>;

        expect(migrated).toEqual(expect.objectContaining({ version: 4, forkVersion: 2, widgetStyle: 'bubble' }));
        expect((migrated.lines as Record<string, unknown>[][])[0]?.[0]?.type).toBe('cache-read');
        expect((migrated.updatemessage as { message: string }).message).toContain('Cache Read/Write');
    });

    it('runs upstream\'s migrations first, then the fork\'s', () => {
        const migrated = migrateConfig({ lines: [[{ type: 'git-branch', metadata: { hideNoGit: 'true' } }]] }) as {
            version?: number;
            forkVersion?: number;
            widgetStyle?: string;
            lines?: { metadata?: Record<string, unknown> }[][];
        };

        expect(migrated.version).toBe(CURRENT_VERSION);
        expect(migrated.forkVersion).toBe(FORK_CURRENT_VERSION);
        expect(migrated.widgetStyle).toBe('classic');
        expect(migrated.lines?.[0]?.[0]?.metadata).toEqual({ hide: 'no-git' });
    });

    it('stops at a fork version with no migration', () => {
        expect(migrateConfig({ version: 4, forkVersion: 9 })).toEqual({ version: 4, forkVersion: 9 });
    });
});

describe('fork migration 0 to 1: widget styles', () => {
    function migrateFromUpstreamV4(data: Record<string, unknown>): Record<string, unknown> {
        const step = forkMigrations.find(m => m.fromForkVersion === 0);
        if (!step) {
            throw new Error('missing fork migration 0');
        }
        return step.migrate({ version: 4, ...data });
    }

    it('adds widgetStyle classic and announces the styles', () => {
        const migrated = migrateFromUpstreamV4({ lines: [[{ type: 'model' }]], powerline: { enabled: true } });

        expect(migrated.forkVersion).toBe(1);
        expect(migrated.version).toBe(4);
        expect(migrated.widgetStyle).toBe('classic');
        const updateMessage = migrated.updatemessage as { message?: string; remaining?: number };
        expect(updateMessage.message).toContain('widget style themes');
        expect(updateMessage.remaining).toBe(12);
    });

    // A config that already ran the fork's old v3->v4 (widget styles) migration
    // keeps its widgetStyle
    it('keeps an existing widgetStyle', () => {
        expect(migrateFromUpstreamV4({ widgetStyle: 'bubble' }).widgetStyle).toBe('bubble');
    });

    it('converts legacy hide flags on a v4 config that skipped the hide flag migration', () => {
        const migrated = migrateFromUpstreamV4({
            widgetStyle: 'classic',
            lines: [[{ id: '1', type: 'git-branch', metadata: { hideNoGit: 'true' } }]]
        }) as { lines?: { metadata?: Record<string, unknown> }[][] };

        expect(migrated.lines?.[0]?.[0]?.metadata).toEqual({ hide: 'no-git' });
    });

    it('leaves already-converted hide lists unchanged', () => {
        const migrated = migrateFromUpstreamV4({ lines: [[{ id: '1', type: 'git-ahead-behind', metadata: { hide: '' } }]] }) as { lines?: { metadata?: Record<string, unknown> }[][] };

        expect(migrated.lines?.[0]?.[0]?.metadata).toEqual({ hide: '' });
    });
});

describe('fork migration 1 to 2: cache widgets', () => {
    function migrateItem(item: Record<string, unknown>): Record<string, unknown> | undefined {
        const migrated = migrateConfig({
            version: 4,
            forkVersion: 1,
            lines: [[item]]
        }) as { lines?: Record<string, unknown>[][] };

        return migrated.lines?.[0]?.[0];
    }

    it.each([
        ['tokens-cache-read', 'cache-read'],
        ['tokens-cache-creation', 'cache-write']
    ])('replaces %s with %s in session scope and the old default color', (type, replacement) => {
        expect(migrateItem({ id: '1', type })).toEqual({
            id: '1',
            type: replacement,
            color: 'cyan',
            metadata: { cacheScopeSession: 'true' }
        });
    });

    it('keeps explicit colors, display options and unrelated metadata', () => {
        const item = migrateItem({
            id: '1',
            type: 'tokens-cache-read',
            color: 'magenta',
            backgroundColor: 'bgBlack',
            rawValue: true,
            bold: true,
            metadata: { custom: 'x' }
        });

        expect(item).toEqual({
            id: '1',
            type: 'cache-read',
            color: 'magenta',
            backgroundColor: 'bgBlack',
            rawValue: true,
            bold: true,
            metadata: { custom: 'x', cacheScopeSession: 'true' }
        });
    });

    it('maps the zero hide state to empty without duplicating it', () => {
        expect(migrateItem({ id: '1', type: 'tokens-cache-creation', metadata: { hide: 'zero' } })?.metadata)
            .toEqual({ hide: 'empty', cacheScopeSession: 'true' });
        expect(migrateItem({ id: '1', type: 'tokens-cache-creation', metadata: { hide: 'zero,empty' } })?.metadata)
            .toEqual({ hide: 'empty', cacheScopeSession: 'true' });
    });

    it('keeps an explicit empty hide list', () => {
        expect(migrateItem({ id: '1', type: 'tokens-cache-read', metadata: { hide: '' } })?.metadata)
            .toEqual({ hide: '', cacheScopeSession: 'true' });
    });

    it.each(['tokens-cached', 'cache-read', '__proto__', 'toString'])('leaves %s untouched', (type) => {
        const item = { id: '1', type, metadata: { hide: 'zero' } };

        expect(migrateItem(item)).toEqual(item);
    });

    it('announces the replacement only when a widget was replaced', () => {
        const replaced = migrateConfig({ version: 4, forkVersion: 1, lines: [[{ id: '1', type: 'tokens-cache-read' }]] }) as Record<string, unknown>;
        const untouched = migrateConfig({ version: 4, forkVersion: 1, lines: [[{ id: '1', type: 'model' }]] }) as Record<string, unknown>;

        expect(replaced.forkVersion).toBe(2);
        expect((replaced.updatemessage as { message?: string }).message).toContain('Cache Read/Write');
        expect(untouched.forkVersion).toBe(2);
        expect(untouched.updatemessage).toBeUndefined();
    });

    it('migrates replaced widgets across multiple lines and leaves non-array lines alone', () => {
        const migrated = migrateConfig({
            version: 4,
            forkVersion: 1,
            lines: [
                [{ id: '1', type: 'model' }, { id: '2', type: 'tokens-cache-read' }],
                [{ id: '3', type: 'tokens-cache-creation' }],
                'not-a-line'
            ]
        }) as { lines: unknown[] };

        expect(migrated.lines[0]).toEqual([
            { id: '1', type: 'model' },
            { id: '2', type: 'cache-read', color: 'cyan', metadata: { cacheScopeSession: 'true' } }
        ]);
        expect(migrated.lines[1]).toEqual([
            { id: '3', type: 'cache-write', color: 'cyan', metadata: { cacheScopeSession: 'true' } }
        ]);
        expect(migrated.lines[2]).toBe('not-a-line');
    });

    it('produces widgets the registry knows', () => {
        for (const type of ['tokens-cache-read', 'tokens-cache-creation']) {
            const replacementType = migrateItem({ id: '1', type })?.type as string;

            expect(getWidget(replacementType)).not.toBeNull();
            expect(getWidget(type)).toBeNull();
        }
    });
});

describe('describeMigrationOrigin', () => {
    it.each([
        ['a v1 config', { lines: [] }, '1'],
        ['an upstream v3 config', { version: 3 }, '3'],
        ['a legacy fork version 6', { version: 6 }, '6'],
        ['a config with forkVersion', { version: 4, forkVersion: 1 }, '4-f1']
    ])('names %s %s', (_label, data, expected) => {
        expect(describeMigrationOrigin(data)).toBe(expected);
    });
});
