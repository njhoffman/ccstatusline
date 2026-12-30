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

import { writeFileAtomic } from '../atomic-write';

let dir: string;
let target: string;

beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-atomic-write-'));
    target = path.join(dir, 'cache.json');
});

afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
});

describe('writeFileAtomic', () => {
    it('creates the file and leaves no temp file', () => {
        writeFileAtomic(target, '{"a":1}');
        expect(fs.readFileSync(target, 'utf8')).toBe('{"a":1}');
        expect(fs.readdirSync(dir)).toEqual(['cache.json']);
    });

    it('replaces the file with a new one rather than rewriting it in place', () => {
        fs.writeFileSync(target, 'old content that is longer');
        const reader = fs.openSync(target, 'r');
        try {
            writeFileAtomic(target, 'new');
            // A reader that opened the old file still reads all of it
            expect(fs.readFileSync(reader, 'utf8')).toBe('old content that is longer');
        } finally {
            fs.closeSync(reader);
        }
        expect(fs.readFileSync(target, 'utf8')).toBe('new');
    });

    it('creates the file with the given mode', () => {
        writeFileAtomic(target, 'secret', { mode: 0o600 });
        expect(fs.statSync(target).mode & 0o777).toBe(0o600);
    });

    it('uses a temp name of its own in the target\'s directory', () => {
        const temps: string[] = [];
        const io = {
            writeFileSync: (filePath: string, content: string | Buffer, options: fs.WriteFileOptions) => {
                temps.push(filePath);
                fs.writeFileSync(filePath, content, options);
            },
            renameSync: (from: string, to: string) => { fs.renameSync(from, to); },
            unlinkSync: (filePath: string) => { fs.unlinkSync(filePath); }
        };
        writeFileAtomic(target, 'a', {}, io);
        writeFileAtomic(target, 'b', {}, io);
        expect(temps).toHaveLength(2);
        expect(temps[0]).not.toBe(temps[1]);
        expect(temps.every(temp => path.dirname(temp) === dir && temp.includes(String(process.pid)))).toBe(true);
    });

    it('throws and keeps the old file, with no temp file left, when the rename fails', () => {
        fs.writeFileSync(target, 'old');
        const io = {
            writeFileSync: (filePath: string, content: string | Buffer, options: fs.WriteFileOptions) => { fs.writeFileSync(filePath, content, options); },
            renameSync: () => { throw new Error('EPERM'); },
            unlinkSync: (filePath: string) => { fs.unlinkSync(filePath); }
        };
        expect(() => { writeFileAtomic(target, 'new', {}, io); }).toThrow('EPERM');
        expect(fs.readFileSync(target, 'utf8')).toBe('old');
        expect(fs.readdirSync(dir)).toEqual(['cache.json']);
    });
});
