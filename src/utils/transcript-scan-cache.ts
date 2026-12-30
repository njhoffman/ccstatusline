import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import v8 from 'node:v8';

import { readJsonlLinesFrom } from './jsonl-lines';
import {
    getSessionCacheDir,
    readSessionCacheBytes,
    writeSessionCacheBytes
} from './session-cache';
import { getPackageVersion } from './terminal';

// A transcript only grows while a session runs, and parsing it is most of a
// render's cost, so a scan's state is kept with the byte offset it reached and
// the next render parses only what was appended. Anything that doesn't line
// up (a replaced or rewritten file, another release, another runtime, a scan
// that needs other collectors) starts over from the beginning.

// 2: a spec may store its state in its own encoding (encode/decode)
const FORMAT = 2;
// Samples of the scanned bytes are checked, so a file rewritten in place to
// the same size or longer isn't resumed: its start, its last bytes before the
// offset (a resume never lands inside a record) and points between
const EDGE_SAMPLE_BYTES = 256;
const INNER_SAMPLES = 8;
const INNER_SAMPLE_BYTES = 64;

interface SavedScan {
    format: number;
    runtime: string;
    version: string;
    path: string;
    dev: number;
    ino: number;
    offset: number;
    fingerprint: string;
    key: string;
    // The state, or the spec's encoding of it
    state: unknown;
}

export interface IncrementalScanSpec<S> {
    // Names what the state collects; a saved state with another key is not used
    key: string;
    create: () => S;
    collect: (state: S, line: string) => void;
    // A cheaper form to save the state in, and the state back from it (null when
    // the saved form isn't usable). The V8 serializer walks every object, so a
    // state of thousands of small ones costs tens of milliseconds a read; one
    // of typed arrays costs well under one.
    encode?: (state: S) => unknown;
    decode?: (saved: unknown) => S | null;
}

export interface IncrementalScanOptions { cacheDir?: string }

export function getTranscriptScanCacheDir(): string {
    return getSessionCacheDir('transcript-scans');
}

function runtimeName(): string {
    return typeof process.versions.bun === 'string' ? `bun ${process.versions.bun}` : `node ${process.versions.node}`;
}

function fingerprintBefore(filePath: string, offset: number): string {
    const hash = createHash('sha1').update(String(offset));
    if (offset === 0) {
        return hash.digest('hex');
    }

    const samples: [number, number][] = [
        [0, Math.min(EDGE_SAMPLE_BYTES, offset)],
        [Math.max(0, offset - EDGE_SAMPLE_BYTES), Math.min(EDGE_SAMPLE_BYTES, offset)]
    ];
    for (let index = 1; index <= INNER_SAMPLES; index++) {
        const position = Math.floor((offset * index) / (INNER_SAMPLES + 1));
        samples.push([position, Math.min(INNER_SAMPLE_BYTES, offset - position)]);
    }

    const fd = fs.openSync(filePath, 'r');
    try {
        for (const [position, length] of samples) {
            const bytes = Buffer.alloc(length);
            fs.readSync(fd, bytes, 0, length, position);
            hash.update(bytes);
        }
    } finally {
        fs.closeSync(fd);
    }
    return hash.digest('hex');
}

function loadSaved<S>(dir: string, filePath: string, stat: fs.Stats, spec: IncrementalScanSpec<S>): { offset: number; state: S } | null {
    const bytes = readSessionCacheBytes(dir, filePath);
    if (!bytes) {
        return null;
    }
    try {
        const saved = v8.deserialize(bytes) as Partial<SavedScan> | null;
        const key = spec.key;
        if (saved?.format !== FORMAT
            || saved.runtime !== runtimeName()
            || saved.version !== getPackageVersion()
            || saved.path !== filePath
            || saved.dev !== stat.dev
            || saved.ino !== stat.ino
            || saved.key !== key
            || typeof saved.offset !== 'number'
            || saved.offset > stat.size
            || saved.fingerprint !== fingerprintBefore(filePath, saved.offset)) {
            return null;
        }
        const state = spec.decode ? spec.decode(saved.state) : saved.state as S;
        return state === null ? null : { offset: saved.offset, state };
    } catch {
        // A torn or foreign file is no state
        return null;
    }
}

/**
 * The scan state for every line of the file: the saved state brought up to
 * date with the lines appended since, or a fresh scan. The state for the
 * complete lines is saved before a final unfinished line is collected into
 * it, so the caller may change the state it gets back.
 */
export function scanJsonlIncrementally<S>(filePath: string, spec: IncrementalScanSpec<S>, options: IncrementalScanOptions = {}): S {
    const dir = options.cacheDir ?? getTranscriptScanCacheDir();
    const stat = fs.statSync(filePath);
    const saved = loadSaved(dir, filePath, stat, spec);
    const state = saved?.state ?? spec.create();
    const start = saved?.offset ?? 0;

    const { end, tail } = readJsonlLinesFrom(filePath, start, (line) => { spec.collect(state, line); });

    if (!saved || end !== start) {
        const record: SavedScan = {
            format: FORMAT,
            runtime: runtimeName(),
            version: getPackageVersion(),
            path: filePath,
            dev: stat.dev,
            ino: stat.ino,
            offset: end,
            fingerprint: fingerprintBefore(filePath, end),
            key: spec.key,
            state: spec.encode ? spec.encode(state) : state
        };
        try {
            writeSessionCacheBytes(dir, filePath, v8.serialize(record));
        } catch {
            // A state that can't be saved costs the next render a full scan
        }
    }

    if (tail !== null) {
        spec.collect(state, tail);
    }
    return state;
}
