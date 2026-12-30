import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';

export interface AtomicWriteFs {
    writeFileSync: (filePath: string, content: string | Buffer, options: fs.WriteFileOptions) => void;
    renameSync: (from: string, to: string) => void;
    unlinkSync: (filePath: string) => void;
}

const NODE_FS: AtomicWriteFs = {
    writeFileSync: (filePath, content, options) => { fs.writeFileSync(filePath, content, options); },
    renameSync: (from, to) => { fs.renameSync(from, to); },
    unlinkSync: (filePath) => { fs.unlinkSync(filePath); }
};

export interface AtomicWriteOptions {
    // Permissions of a file the write creates
    mode?: number;
}

/**
 * Replaces a file shared between processes so a reader sees the old content
 * or the new, never a torn mix: the content goes to a temp file in the same
 * directory, under a name no other writer uses, which is then renamed over
 * the target. Throws when the write fails, leaving the target untouched and
 * no temp file behind.
 */
export function writeFileAtomic(
    filePath: string,
    content: string | Buffer,
    options: AtomicWriteOptions = {},
    io: AtomicWriteFs = NODE_FS
): void {
    const tempPath = `${filePath}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
    try {
        io.writeFileSync(tempPath, content, { flag: 'wx', ...(options.mode === undefined ? {} : { mode: options.mode }) });
        io.renameSync(tempPath, filePath);
    } catch (error) {
        try {
            io.unlinkSync(tempPath);
        } catch {
            // Never created
        }
        throw error;
    }
}
