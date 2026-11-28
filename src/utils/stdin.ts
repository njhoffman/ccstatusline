import type { Readable } from 'node:stream';

/**
 * Default time to wait for the status JSON before giving up on EOF.
 * Override with CCSTATUSLINE_STDIN_TIMEOUT_MS.
 */
const DEFAULT_STDIN_TIMEOUT_MS = 5000;

function getStdinTimeoutMs(): number {
    const raw = Number(process.env.CCSTATUSLINE_STDIN_TIMEOUT_MS);
    return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_STDIN_TIMEOUT_MS;
}

/** Text chunks from an input, and how to let go of it once reading stops. */
export interface StdinSource {
    isTTY: boolean;
    chunks: AsyncIterable<string>;
    close: () => void;
}

/** A Node stream as a source; how Node reads stdin. */
export function nodeStreamSource(stream: Readable & { isTTY?: boolean }): StdinSource {
    return {
        isTTY: stream.isTTY === true,
        chunks: (async function* () {
            stream.setEncoding('utf8');
            for await (const chunk of stream) {
                yield chunk as string;
            }
        })(),
        close: () => {
            stream.pause();
            const unref = Reflect.get(stream, 'unref') as unknown;
            if (typeof unref === 'function') {
                unref.call(stream);
            }
        }
    };
}

// Under Bun, process.stdin misses input a parent wrote in one go before
// closing the pipe (execFileSync's input), so Bun's own stream is read
function bunStdinSource(): StdinSource {
    const reader = Bun.stdin.stream().getReader();
    const decoder = new TextDecoder();
    return {
        isTTY: process.stdin.isTTY,
        chunks: (async function* () {
            for (;;) {
                const { done, value } = await reader.read();
                if (done) {
                    const tail = decoder.decode();
                    if (tail) {
                        yield tail;
                    }
                    return;
                }
                yield decoder.decode(value, { stream: true });
            }
        })(),
        close: () => {
            reader.cancel().catch(() => undefined);
        }
    };
}

function processStdinSource(): StdinSource {
    return typeof Bun !== 'undefined' ? bunStdinSource() : nodeStreamSource(process.stdin);
}

/**
 * Reads the piped status JSON.
 *
 * A host that writes the payload but never closes the write end leaves the
 * read suspended forever, and the process outlives the render it was spawned
 * for. The timeout bounds that: whatever arrived is still worth rendering,
 * because the payload is written in one shot, so a timeout means the EOF is
 * missing rather than the data.
 */
export async function readStdin(open: () => StdinSource = processStdinSource): Promise<string | null> {
    // A terminal on stdin means nothing is piped
    if (process.stdin.isTTY) {
        return null;
    }

    const source = open();
    if (source.isTTY) {
        return null;
    }

    const chunks: string[] = [];
    const read = async (): Promise<string> => {
        for await (const chunk of source.chunks) {
            chunks.push(chunk);
        }
        return chunks.join('');
    };

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([
            read(),
            new Promise<string>((resolve) => {
                timer = setTimeout(() => {
                    resolve(chunks.join(''));
                }, getStdinTimeoutMs());
            })
        ]);
    } catch {
        return null;
    } finally {
        if (timer) {
            clearTimeout(timer);
        }
        // The read can still hold the input open after the race settles
        source.close();
    }
}
