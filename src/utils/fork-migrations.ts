import {
    CURRENT_VERSION,
    FORK_CURRENT_VERSION
} from '../types/Settings';

import {
    detectVersion,
    migrateConfig as migrateUpstreamConfig,
    migrateHideFlags,
    needsMigration as needsUpstreamMigration
} from './migrations';

// This fork's settings changes run after upstream's migrations and are counted
// in their own forkVersion field, so upstream can add versions without either
// side's numbers colliding. A config without forkVersion is at fork version 0.

interface ForkMigration {
    fromForkVersion: number;
    toForkVersion: number;
    description: string;
    migrate: (data: Record<string, unknown>) => Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// The fork's Tokens Cache Read/Creation widgets duplicated upstream's Cache
// Read/Write widgets. They always showed cumulative session totals in cyan,
// while the replacements default to per-turn scope and their own colors.
const FORK_CACHE_WIDGET_REPLACEMENTS = new Map<string, string>([
    ['tokens-cache-read', 'cache-read'],
    ['tokens-cache-creation', 'cache-write']
]);

const FORK_CACHE_WIDGET_COLOR = 'cyan';

function replaceForkCacheWidget(item: unknown): unknown {
    if (!isRecord(item) || typeof item.type !== 'string') {
        return item;
    }

    const replacementType = FORK_CACHE_WIDGET_REPLACEMENTS.get(item.type);
    if (!replacementType) {
        return item;
    }

    const metadata: Record<string, unknown> = isRecord(item.metadata) ? { ...item.metadata } : {};
    metadata.cacheScopeSession = 'true';

    // The replacements hide on 'empty' (no cache activity) where the fork's
    // widgets hid on 'zero'
    if (typeof metadata.hide === 'string') {
        const states = metadata.hide
            .split(',')
            .filter(state => state.length > 0)
            .map(state => (state === 'zero' ? 'empty' : state));
        metadata.hide = [...new Set(states)].join(',');
    }

    return {
        ...item,
        type: replacementType,
        color: typeof item.color === 'string' ? item.color : FORK_CACHE_WIDGET_COLOR,
        metadata
    };
}

export const forkMigrations: ForkMigration[] = [
    {
        fromForkVersion: 0,
        toForkVersion: 1,
        description: 'Add widget style themes',
        migrate: (data) => {
            // Configs that reached upstream's v4 through the fork's earlier
            // widget-style migration never ran the hide flag conversion. It leaves
            // items without legacy flags untouched, so re-running it is safe.
            const migrated: Record<string, unknown> = { ...migrateHideFlags(data), forkVersion: 1 };

            if (typeof data.widgetStyle !== 'string') {
                migrated.widgetStyle = 'classic';
            }

            migrated.updatemessage = {
                message: 'ccstatusline updated: widget style themes added (bubble, slashed, minimal, rainbow, pure)',
                remaining: 12
            };

            return migrated;
        }
    },
    {
        fromForkVersion: 1,
        toForkVersion: 2,
        description: 'Replace the fork cache widgets with Cache Read/Write',
        migrate: (data) => {
            const migrated: Record<string, unknown> = { ...data, forkVersion: 2 };
            let replacedCount = 0;

            if (Array.isArray(data.lines)) {
                migrated.lines = data.lines.map((line: unknown) => (Array.isArray(line)
                    ? line.map((item: unknown) => {
                        const replaced = replaceForkCacheWidget(item);
                        if (replaced !== item) {
                            replacedCount++;
                        }
                        return replaced;
                    })
                    : line));
            }

            if (replacedCount > 0) {
                migrated.updatemessage = {
                    message: 'ccstatusline updated: Tokens Cache Read/Creation widgets replaced by Cache Read/Write (session scope)',
                    remaining: 12
                };
            }

            return migrated;
        }
    }
];

// Before forkVersion, the fork numbered its migrations after upstream's v4:
// version 5 added widget styles and 6 replaced the cache widgets. A config at 5
// or 6 without forkVersion is one of those. Once upstream has a version 5 of
// its own, such a config can't be told apart from upstream's, so this goes at
// the next upstream merge, by when every config has loaded once.
const LEGACY_FORK_BASE_VERSION = 4;
const LEGACY_FORK_VERSIONS = new Map<number, number>([
    [5, 1],
    [6, 2]
]);

export function convertLegacyForkVersion(data: unknown): unknown {
    if (!isRecord(data) || 'forkVersion' in data || typeof data.version !== 'number') {
        return data;
    }

    const forkVersion = LEGACY_FORK_VERSIONS.get(data.version);
    return forkVersion === undefined
        ? data
        : { ...data, version: LEGACY_FORK_BASE_VERSION, forkVersion };
}

function detectForkVersion(data: Record<string, unknown>): number {
    return typeof data.forkVersion === 'number' ? data.forkVersion : 0;
}

// Fork migrations follow upstream's: they run on a config with a version,
// including one the v1 migration just gave a version, and leave alone one
// upstream doesn't migrate either (an invalid version, or modern settings that
// only leave the version out)
function needsForkMigration(data: unknown): boolean {
    return isRecord(data)
        && typeof data.version === 'number'
        && detectForkVersion(data) < FORK_CURRENT_VERSION;
}

export function needsMigration(data: unknown, targetVersion = CURRENT_VERSION): boolean {
    const converted = convertLegacyForkVersion(data);
    return converted !== data
        || needsUpstreamMigration(converted, targetVersion)
        || needsForkMigration(converted);
}

export function migrateConfig(data: unknown, targetVersion = CURRENT_VERSION): unknown {
    const migrated = migrateUpstreamConfig(convertLegacyForkVersion(data), targetVersion);
    if (!needsForkMigration(migrated) || !isRecord(migrated)) {
        return migrated;
    }

    let current: Record<string, unknown> = { ...migrated };
    let forkVersion = detectForkVersion(current);
    while (forkVersion < FORK_CURRENT_VERSION) {
        const migration = forkMigrations.find(m => m.fromForkVersion === forkVersion);
        if (!migration) {
            break;
        }
        current = migration.migrate(current);
        forkVersion = migration.toForkVersion;
    }

    return current;
}

// The version a migration starts from, as the backup beside settings.json names
// it: <version> for a config without forkVersion, which covers upstream's
// versions and the fork's legacy 5 and 6, and <version>-f<forkVersion> after
export function describeMigrationOrigin(data: unknown): string {
    const version = detectVersion(data);
    return isRecord(data) && typeof data.forkVersion === 'number'
        ? `${version}-f${data.forkVersion}`
        : `${version}`;
}
