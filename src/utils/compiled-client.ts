import * as fs from 'node:fs';

const ELF_MAGIC = Buffer.from([0x7F, 0x45, 0x4C, 0x46]);

/**
 * Whether the ccstatusline-client at this path is the compiled one, which talks to
 * the render server itself: only the sh script needs socat.
 */
export function isCompiledClient(file: string): boolean {
    let fd: number | null = null;
    try {
        fd = fs.openSync(file, 'r');
        const head = Buffer.alloc(ELF_MAGIC.length);
        return fs.readSync(fd, head, 0, head.length, 0) === head.length && head.equals(ELF_MAGIC);
    } catch {
        return false;
    } finally {
        if (fd !== null) {
            fs.closeSync(fd);
        }
    }
}
