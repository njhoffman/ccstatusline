import * as fs from 'node:fs';
import { StringDecoder } from 'node:string_decoder';

/** Read size for both sync iterators. Exported so tests size records against it rather than a copy. */
export const JSONL_READ_CHUNK_BYTES = 1024 * 1024;
// Reading from the end starts smaller: the record wanted is mostly among the last few
const REVERSE_FIRST_READ_BYTES = 64 * 1024;

/**
 * Splits byte chunks using JSONL's LF delimiter without interpreting Unicode
 * line separators or lone carriage returns as record boundaries.
 */
class JsonlLineSplitter {
    private decoder = new StringDecoder('utf8');
    private readonly fragments: string[] = [];
    private hasBytesInLine = false;
    private isFirstLine = true;

    * write(chunk: Buffer): Generator<string> {
        let start = 0;
        let newline = chunk.indexOf(0x0a, start);

        while (newline !== -1) {
            this.append(chunk.subarray(start, newline));
            const line = this.finishLine();
            if (line !== null) {
                yield line;
            }

            start = newline + 1;
            newline = chunk.indexOf(0x0a, start);
        }

        this.append(chunk.subarray(start));
    }

    * end(): Generator<string> {
        if (!this.hasBytesInLine) {
            return;
        }

        const line = this.finishLine();
        if (line !== null) {
            yield line;
        }
    }

    private append(bytes: Buffer): void {
        if (bytes.length === 0) {
            return;
        }

        this.hasBytesInLine = true;
        const decoded = this.decoder.write(bytes);
        if (decoded.length > 0) {
            this.fragments.push(decoded);
        }
    }

    private finishLine(): string | null {
        const decodedTail = this.decoder.end();
        if (decodedTail.length > 0) {
            this.fragments.push(decodedTail);
        }

        let line = this.fragments.join('');
        this.fragments.length = 0;
        this.decoder = new StringDecoder('utf8');
        this.hasBytesInLine = false;

        if (this.isFirstLine) {
            this.isFirstLine = false;
            if (line.charCodeAt(0) === 0xfeff) {
                line = line.slice(1);
            }
        }

        if (line.endsWith('\r')) {
            line = line.slice(0, -1);
        }

        return line.length > 0 ? line : null;
    }
}

/**
 * Index of the last LF before `end`, or -1 when there is none. Buffer.lastIndexOf
 * counts a negative offset from the end of the buffer, so `end === 0` must not
 * reach it: the search would wrap around to the chunk's last newline.
 */
function lastNewlineBefore(chunk: Buffer, end: number): number {
    return end > 0 ? chunk.lastIndexOf(0x0a, end - 1) : -1;
}

function decodeReverseLine(segments: Buffer[], totalBytes: number, stripBom: boolean): string | null {
    let lineBuffer: Buffer;
    if (segments.length === 1) {
        const segment = segments[0];
        if (!segment) {
            return null;
        }
        lineBuffer = segment;
    } else {
        lineBuffer = Buffer.concat(segments.slice().reverse(), totalBytes);
    }

    let line = lineBuffer.toString('utf8');
    if (stripBom && line.charCodeAt(0) === 0xfeff) {
        line = line.slice(1);
    }
    if (line.endsWith('\r')) {
        line = line.slice(0, -1);
    }

    return line.length > 0 ? line : null;
}

/**
 * Stream a JSONL file line-by-line without materializing the whole file as one
 * string. Claude Code session transcripts can exceed Node's max string length
 * (~512MB / 0x1fffffe8), so `fs.readFile(..., 'utf-8')` throws and callers that
 * catch the error end up reporting zeros.
 */
export async function* iterateJsonlLines(filePath: string): AsyncGenerator<string> {
    const stream = fs.createReadStream(filePath, { highWaterMark: JSONL_READ_CHUNK_BYTES });
    const splitter = new JsonlLineSplitter();
    // Active read errors reject the async iterator. This listener also covers a
    // late close error emitted after iterator cleanup on network filesystems.
    stream.on('error', () => undefined);

    try {
        for await (const chunk of stream as AsyncIterable<Buffer>) {
            for (const line of splitter.write(chunk)) {
                yield line;
            }
        }

        for (const line of splitter.end()) {
            yield line;
        }
    } finally {
        stream.destroy();
    }
}

/**
 * Synchronous line iterator for call sites that cannot be async.
 * Decodes chunk segments incrementally so multi-byte UTF-8 sequences and long
 * records spanning chunks remain correct without repeatedly copying prefixes.
 */
export function* iterateJsonlLinesSync(filePath: string): Generator<string> {
    const fd = fs.openSync(filePath, 'r');
    try {
        const scratch = Buffer.allocUnsafe(JSONL_READ_CHUNK_BYTES);
        const splitter = new JsonlLineSplitter();

        for (;;) {
            const bytesRead = fs.readSync(fd, scratch, 0, scratch.length, null);
            if (bytesRead === 0) {
                break;
            }

            for (const line of splitter.write(scratch.subarray(0, bytesRead))) {
                yield line;
            }
        }

        for (const line of splitter.end()) {
            yield line;
        }
    } finally {
        fs.closeSync(fd);
    }
}

/**
 * Reads JSONL records from newest to oldest without loading the whole file.
 * This is intended for widgets that only need the latest matching record.
 */
export function* iterateJsonlLinesReverseSync(filePath: string): Generator<string> {
    const fd = fs.openSync(filePath, 'r');
    try {
        let position = fs.fstatSync(fd).size;
        const segments: Buffer[] = [];
        let totalBytes = 0;

        for (let nextRead = REVERSE_FIRST_READ_BYTES; position > 0; nextRead = Math.min(nextRead * 2, JSONL_READ_CHUNK_BYTES)) {
            const readSize = Math.min(nextRead, position);
            position -= readSize;

            const chunk = Buffer.allocUnsafe(readSize);
            fs.readSync(fd, chunk, 0, readSize, position);
            let end = chunk.length;
            let newline = lastNewlineBefore(chunk, end);

            while (newline !== -1) {
                const segment = chunk.subarray(newline + 1, end);
                if (segment.length > 0) {
                    segments.push(segment);
                    totalBytes += segment.length;
                }

                const line = decodeReverseLine(segments, totalBytes, false);
                segments.length = 0;
                totalBytes = 0;
                if (line !== null) {
                    yield line;
                }

                end = newline;
                newline = lastNewlineBefore(chunk, end);
            }

            if (end > 0) {
                const segment = chunk.subarray(0, end);
                segments.push(segment);
                totalBytes += segment.length;
            }
        }

        if (totalBytes > 0) {
            const line = decodeReverseLine(segments, totalBytes, true);
            if (line !== null) {
                yield line;
            }
        }
    } finally {
        fs.closeSync(fd);
    }
}

export function parseJsonlLine(line: string): unknown {
    try {
        return JSON.parse(line) as unknown;
    } catch {
        return null;
    }
}

export interface JsonlRangeResult {
    // The byte offset just past the last complete (newline-ended) line read
    end: number;
    // The text after that offset when the file doesn't end with a newline: a
    // record still being written, or a file without a final newline
    tail: string | null;
}

// A line's text as the splitter above makes it: BOM stripped from the file's
// first line, a trailing CR dropped, empty lines skipped
function normalizeLine(bytes: Buffer, isFileStart: boolean): string | null {
    let line = bytes.toString('utf8');
    if (isFileStart && line.charCodeAt(0) === 0xfeff) {
        line = line.slice(1);
    }
    if (line.endsWith('\r')) {
        line = line.slice(0, -1);
    }
    return line.length > 0 ? line : null;
}

/**
 * Reads the complete lines from byte offset `start` on, handing each to
 * `onLine`, for scans that resume where an earlier one stopped. The split
 * matches iterateJsonlLines: LF only, so a newline byte never falls inside a
 * multi-byte character.
 */
export function readJsonlLinesFrom(filePath: string, start: number, onLine: (line: string) => void): JsonlRangeResult {
    const fd = fs.openSync(filePath, 'r');
    try {
        // One byte over what is left, so a file that holds still ends in one short read
        const left = Math.max(0, fs.fstatSync(fd).size - start);
        const scratch = Buffer.allocUnsafe(Math.min(left + 1, JSONL_READ_CHUNK_BYTES));
        const pending: Buffer[] = [];
        let pendingBytes = 0;
        let position = start;
        let lineStart = start;

        for (;;) {
            const bytesRead = fs.readSync(fd, scratch, 0, scratch.length, position);
            if (bytesRead === 0) {
                break;
            }
            const chunk = scratch.subarray(0, bytesRead);
            let from = 0;
            let newline = chunk.indexOf(0x0a, from);
            while (newline !== -1) {
                const piece = chunk.subarray(from, newline);
                const bytes = pending.length > 0 ? Buffer.concat([...pending, piece], pendingBytes + piece.length) : piece;
                const line = normalizeLine(bytes, lineStart === 0);
                if (line !== null) {
                    onLine(line);
                }
                pending.length = 0;
                pendingBytes = 0;
                lineStart = position + newline + 1;
                from = newline + 1;
                newline = chunk.indexOf(0x0a, from);
            }
            if (from < bytesRead) {
                // Copied, since the scratch buffer is reused for the next read
                const rest = Buffer.from(chunk.subarray(from));
                pending.push(rest);
                pendingBytes += rest.length;
            }
            position += bytesRead;
        }

        const tail = pendingBytes > 0 ? normalizeLine(Buffer.concat(pending, pendingBytes), lineStart === 0) : null;
        return { end: lineStart, tail };
    } finally {
        fs.closeSync(fd);
    }
}
