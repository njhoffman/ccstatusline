import * as fs from 'node:fs';
import * as path from 'node:path';

export type ManifestSource
    = 'package.json'
        | 'Cargo.toml'
        | 'pyproject.toml'
        | 'composer.json'
        | 'deno.json'
        | 'VERSION'
        | 'version.txt';

export interface ManifestVersion {
    // Without a leading v, e.g. 2.22.0
    version: string;
    source: ManifestSource;
    dir: string;
}

export interface TagVersion {
    tag: string;
    // The tag without a leading v
    version: string;
    // Commits from the tag to HEAD
    distance: number;
}

// Looks like a version: a digit first, then version characters only
const VERSION_PATTERN = /^\d[0-9A-Za-z.+-]*$/;

export function normalizeVersion(raw: string): string | null {
    const trimmed = raw.trim().replace(/^v(?=\d)/i, '');
    return VERSION_PATTERN.test(trimmed) ? trimmed : null;
}

function readFile(filePath: string): string | null {
    try {
        return fs.readFileSync(filePath, 'utf-8');
    } catch {
        return null;
    }
}

function readJsonVersion(filePath: string): string | null {
    const content = readFile(filePath);
    if (content === null) {
        return null;
    }
    try {
        // JSON.parse rejects the byte-order mark some editors write
        const parsed: unknown = JSON.parse(content.replace(/^\uFEFF/, ''));
        if (parsed && typeof parsed === 'object' && 'version' in parsed) {
            const version = parsed.version;
            return typeof version === 'string' ? normalizeVersion(version) : null;
        }
    } catch {
        return null;
    }
    return null;
}

/**
 * The string `version` key of the first of `sections` that has one. A minimal
 * line reader rather than a TOML parser: it knows [section] headers, bare
 * `version = "..."` keys and comments, which is all manifests use for it.
 * `version.workspace = true` and other non-string values are skipped.
 */
export function readTomlVersion(content: string, sections: string[]): string | null {
    const found = new Map<string, string>();
    let section = '';
    for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (line.startsWith('#') || line.length === 0) {
            continue;
        }
        // [table] or [[array-of-tables]], optionally followed by a comment. An
        // array table keeps its brackets, so it never matches a section asked for.
        const header = /^(\[\[?)\s*([^\]]+?)\s*\]\]?\s*(?:#.*)?$/.exec(line);
        if (header?.[2] !== undefined) {
            section = header[1] === '[[' ? `[[${header[2]}]]` : header[2];
            continue;
        }
        if (!sections.includes(section) || found.has(section)) {
            continue;
        }
        const match = /^version\s*=\s*(["'])(.*?)\1\s*(?:#.*)?$/.exec(line);
        if (match?.[2] !== undefined) {
            const version = normalizeVersion(match[2]);
            if (version !== null) {
                found.set(section, version);
            }
        }
    }
    for (const name of sections) {
        const version = found.get(name);
        if (version !== undefined) {
            return version;
        }
    }
    return null;
}

function readTomlFileVersion(filePath: string, sections: string[]): string | null {
    const content = readFile(filePath);
    return content === null ? null : readTomlVersion(content, sections);
}

function readPlainVersion(filePath: string): string | null {
    const content = readFile(filePath);
    if (content === null) {
        return null;
    }
    const firstLine = content.split(/\r?\n/).find(line => line.trim().length > 0);
    return firstLine === undefined ? null : normalizeVersion(firstLine);
}

// In the order they are tried within one directory
const READERS: { source: ManifestSource; read: (filePath: string) => string | null }[] = [
    { source: 'package.json', read: readJsonVersion },
    { source: 'Cargo.toml', read: filePath => readTomlFileVersion(filePath, ['package', 'workspace.package']) },
    { source: 'pyproject.toml', read: filePath => readTomlFileVersion(filePath, ['project', 'tool.poetry']) },
    { source: 'composer.json', read: readJsonVersion },
    { source: 'deno.json', read: readJsonVersion },
    { source: 'VERSION', read: readPlainVersion },
    { source: 'version.txt', read: readPlainVersion }
];

function readDirectoryVersion(dir: string): ManifestVersion | null {
    for (const reader of READERS) {
        const version = reader.read(path.join(dir, reader.source));
        if (version !== null) {
            return { version, source: reader.source, dir };
        }
    }
    return null;
}

// The path with symlinks resolved, so it compares with what git reports as the
// repository root; the path as given when it can't be resolved
function realPath(dir: string): string {
    const resolved = path.resolve(dir);
    try {
        return fs.realpathSync(resolved);
    } catch {
        return resolved;
    }
}

function isWithin(dir: string, root: string): boolean {
    const relative = path.relative(root, dir);
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/**
 * The version of the nearest manifest from `startDir` up to `stopDir`
 * (inclusive). A directory whose manifests carry no version, such as a
 * private package.json without one, does not stop the walk. A start outside
 * `stopDir` reads only the start directory.
 */
export function findManifestVersion(startDir: string, stopDir: string): ManifestVersion | null {
    let dir = realPath(startDir);
    const stop = realPath(stopDir);
    if (!isWithin(dir, stop)) {
        return readDirectoryVersion(dir);
    }

    for (;;) {
        const found = readDirectoryVersion(dir);
        if (found !== null) {
            return found;
        }
        if (dir === stop) {
            return null;
        }
        const parent = path.dirname(dir);
        if (parent === dir) {
            return null;
        }
        dir = parent;
    }
}

/** Parses `git describe --tags --long` output: `v2.22.0-3-gabc1234`. */
export function parseDescribe(output: string): TagVersion | null {
    const match = /^(.*)-(\d+)-g[0-9a-f]+$/.exec(output.trim());
    if (match?.[1] === undefined || match[2] === undefined) {
        return null;
    }
    const version = normalizeVersion(match[1]);
    return version === null ? null : { tag: match[1], version, distance: Number(match[2]) };
}

export type VersionSourceMode = 'auto' | 'manifest' | 'tag';

export interface ProjectVersionRequest {
    mode: VersionSourceMode;
    // Whether the caller shows commits since the tag
    wantDistance: boolean;
    // Whether the caller marks a manifest version that has no tag
    wantUnreleased: boolean;
}

export interface ProjectVersion {
    version: string;
    // A manifest file name, or 'tag'
    source: ManifestSource | 'tag';
    // Commits since the tag, when the version shown is the nearest tag's
    distance: number | null;
    // True when a manifest version has no matching tag in the repository
    unreleased: boolean;
}

export interface ProjectVersionDeps {
    git: (args: string[]) => string | null;
    cwd: string | undefined;
    home: string;
    findManifest: typeof findManifestVersion;
}

const DESCRIBE_ARGS = ['describe', '--tags', '--long', '--match', 'v[0-9]*', '--match', '[0-9]*'];

/**
 * The project's version: from the nearest manifest between the session's
 * directory and the repository root (or the home directory outside one), from
 * the nearest version tag, or either in that order, as `mode` says. Git is
 * asked only for what the request needs.
 */
export function resolveProjectVersion(request: ProjectVersionRequest, deps: ProjectVersionDeps): ProjectVersion | null {
    const cwd = deps.cwd;
    const gitRoot = cwd === undefined ? null : deps.git(['rev-parse', '--show-toplevel']);

    let tagCache: TagVersion | null | undefined;
    const getTag = (): TagVersion | null => {
        if (tagCache === undefined) {
            const output = gitRoot === null ? null : deps.git(DESCRIBE_ARGS);
            tagCache = output === null ? null : parseDescribe(output);
        }
        return tagCache;
    };

    const manifest = request.mode === 'tag' || cwd === undefined
        ? null
        : deps.findManifest(cwd, gitRoot ?? deps.home);

    if (manifest !== null) {
        const tag = request.wantDistance ? getTag() : null;
        let unreleased = false;
        if (request.wantUnreleased && gitRoot !== null) {
            const tagged = deps.git(['tag', '--list', `v${manifest.version}`, manifest.version]);
            unreleased = tagged === null;
        }
        return {
            version: manifest.version,
            source: manifest.source,
            distance: tag !== null && tag.version === manifest.version ? tag.distance : null,
            unreleased
        };
    }

    if (request.mode === 'manifest') {
        return null;
    }

    const tag = getTag();
    return tag === null
        ? null
        : { version: tag.version, source: 'tag', distance: tag.distance, unreleased: false };
}
