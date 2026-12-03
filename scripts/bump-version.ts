#!/usr/bin/env bun

// Sets the release version everywhere it is written, and moves CHANGELOG.md's
// [Unreleased] entries into the new version's section:
//   bun run scripts/bump-version.ts patch|minor|major|X.Y.Z [--date YYYY-MM-DD]
// The version sites are package.json, plugin/.claude-plugin/plugin.json and
// .claude-plugin/marketplace.json (twice); src/__tests__/version-sites.test.ts
// checks they agree.

import {
    readFileSync,
    writeFileSync
} from 'node:fs';
import { join } from 'node:path';

export type BumpLevel = 'patch' | 'minor' | 'major';

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
const VERSION_FIELD = /("version"\s*:\s*")([^"]*)(")/g;

/** The version after a bump, or the explicit X.Y.Z given; null for anything else. */
export function nextVersion(current: string, target: string): string | null {
    if (SEMVER.test(target)) {
        return target;
    }
    const match = SEMVER.exec(current);
    if (!match) {
        return null;
    }
    const [major, minor, patch] = [Number(match[1]), Number(match[2]), Number(match[3])];
    switch (target) {
        case 'major':
            return `${major + 1}.0.0`;
        case 'minor':
            return `${major}.${minor + 1}.0`;
        case 'patch':
            return `${major}.${minor}.${patch + 1}`;
        default:
            return null;
    }
}

/**
 * Rewrites the "version" fields of a JSON file's text in place, keeping its
 * layout. `count` limits it to the first fields (package.json's own, not any
 * nested one); it throws when the file has fewer.
 */
export function replaceVersionFields(text: string, version: string, count?: number): string {
    let seen = 0;
    const result = text.replace(VERSION_FIELD, (whole, open: string, _old: string, close: string) => {
        seen++;
        return count === undefined || seen <= count ? `${open}${version}${close}` : whole;
    });
    if (seen === 0 || (count !== undefined && seen < count)) {
        throw new Error(`expected ${count ?? 'a'} "version" field(s), found ${seen}`);
    }
    return result;
}

/**
 * Opens the new version's section under an empty [Unreleased], holding what
 * [Unreleased] held. Throws without an [Unreleased] heading, or when the
 * version already has a section.
 */
export function rollChangelog(text: string, version: string, date: string): string {
    const heading = '## [Unreleased]';
    const start = text.indexOf(heading);
    if (start === -1) {
        throw new Error('CHANGELOG.md has no "## [Unreleased]" heading');
    }
    if (text.includes(`## [${version}]`)) {
        throw new Error(`CHANGELOG.md already has a section for ${version}`);
    }
    const bodyStart = start + heading.length;
    const next = text.indexOf('\n## [', bodyStart);
    const bodyEnd = next === -1 ? text.length : next + 1;
    const body = text.slice(bodyStart, bodyEnd).replace(/^\n+/, '').replace(/\n+$/, '');
    const section = body.length > 0 ? `\n\n${body}\n` : '\n';
    return `${text.slice(0, bodyStart)}\n\n## [${version}] - ${date}${section}\n${text.slice(bodyEnd)}`;
}

export interface VersionSite {
    path: string;
    // How many "version" fields to rewrite from the top; all when unset
    count?: number;
}

export const VERSION_SITES: VersionSite[] = [
    { path: 'package.json', count: 1 },
    { path: 'plugin/.claude-plugin/plugin.json', count: 1 },
    { path: '.claude-plugin/marketplace.json' }
];

function today(): string {
    const now = new Date();
    const pad = (value: number) => String(value).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function bumpVersion(root: string, target: string, date: string = today()): { from: string; to: string } {
    const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8')) as { version?: unknown };
    const from = typeof packageJson.version === 'string' ? packageJson.version : '';
    const to = nextVersion(from, target);
    if (to === null) {
        throw new Error(`cannot bump ${from || 'an unversioned package.json'} to "${target}": use patch, minor, major or X.Y.Z`);
    }

    // Read everything first, so a failure writes nothing
    const updates = VERSION_SITES.map((site) => {
        const filePath = join(root, site.path);
        return { filePath, text: replaceVersionFields(readFileSync(filePath, 'utf-8'), to, site.count) };
    });
    const changelogPath = join(root, 'CHANGELOG.md');
    updates.push({ filePath: changelogPath, text: rollChangelog(readFileSync(changelogPath, 'utf-8'), to, date) });

    for (const update of updates) {
        writeFileSync(update.filePath, update.text, 'utf-8');
    }
    return { from, to };
}

/** The target and optional --date of the command line; null when they don't parse. */
export function parseBumpArgs(args: string[]): { target: string; date?: string } | null {
    let target: string | undefined;
    let date: string | undefined;
    for (let index = 0; index < args.length; index++) {
        const arg = args[index];
        if (arg === '--date') {
            date = args[++index];
            if (date === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
                return null;
            }
        } else if (arg === undefined || arg.startsWith('--') || target !== undefined) {
            return null;
        } else {
            target = arg;
        }
    }
    return target === undefined ? null : { target, date };
}

if (import.meta.main) {
    const parsed = parseBumpArgs(process.argv.slice(2));
    if (!parsed) {
        console.error('usage: bun run scripts/bump-version.ts patch|minor|major|X.Y.Z [--date YYYY-MM-DD]');
        process.exit(2);
    }
    try {
        const { from, to } = bumpVersion(process.cwd(), parsed.target, parsed.date);
        console.log(`${from} -> ${to}: ${[...VERSION_SITES.map(site => site.path), 'CHANGELOG.md'].join(', ')}`);
    } catch (error) {
        console.error(`bump-version: ${error instanceof Error ? error.message : String(error)}`);
        process.exit(1);
    }
}
