import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';

import {
    STATUS_PROTOCOL,
    type ServerStatus
} from './render-server';

// ccstatusline --serve-status: asks the running render server for its
// statistics over its socket and prints them, to tune CCSTATUSLINE_CLIENT_TIMEOUT.

export const SERVE_STATUS_FLAG = '--serve-status';
const STATUS_TIMEOUT_MS = 3000;

export type StatusResult
    = | { ok: true; status: ServerStatus }
        | { ok: false; message: string };

function noServer(socketPath: string): string {
    return `No render server is running on ${socketPath}.`;
}

/** The server's statistics, or why there are none. */
export function requestServerStatus(socketPath: string, timeoutMs = STATUS_TIMEOUT_MS): Promise<StatusResult> {
    // Bun throws at once for a socket that isn't there
    if (!fs.existsSync(socketPath)) {
        return Promise.resolve({ ok: false, message: noServer(socketPath) });
    }
    return new Promise((resolve) => {
        const chunks: Buffer[] = [];
        let settled = false;
        const finish = (result: StatusResult) => {
            if (!settled) {
                settled = true;
                connection.destroy();
                resolve(result);
            }
        };
        const connection = net.connect(socketPath, () => {
            // Its side stays open, as a draw's does: the server takes a closed side as a client gone
            connection.write(`${STATUS_PROTOCOL}\0`);
        });
        connection.setTimeout(timeoutMs, () => {
            // A server older than --serve-status waits for the rest of a draw
            finish({ ok: false, message: `The render server on ${socketPath} did not answer within ${timeoutMs / 1000} s: it is busy, or older than --serve-status.` });
        });
        connection.on('data', (chunk: Buffer) => chunks.push(chunk));
        connection.on('error', (error: NodeJS.ErrnoException) => {
            const gone = error.code === 'ENOENT' || error.code === 'ECONNREFUSED';
            finish({ ok: false, message: gone ? noServer(socketPath) : `Could not reach the render server on ${socketPath}: ${error.message}` });
        });
        connection.on('end', () => {
            const answer = Buffer.concat(chunks).toString('utf8');
            if (!answer.startsWith('ok\n')) {
                finish({ ok: false, message: `The render server on ${socketPath} did not send its statistics.` });
                return;
            }
            try {
                finish({ ok: true, status: JSON.parse(answer.slice(3)) as ServerStatus });
            } catch {
                finish({ ok: false, message: `The render server on ${socketPath} sent statistics that could not be read.` });
            }
        });
    });
}

export function formatDuration(ms: number): string {
    const total = Math.max(0, Math.floor(ms / 1000));
    const days = Math.floor(total / 86400);
    const hours = Math.floor((total % 86400) / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    const parts = [
        ...(days > 0 ? [`${days}d`] : []),
        ...(days > 0 || hours > 0 ? [`${hours}h`] : []),
        ...(days > 0 || hours > 0 || minutes > 0 ? [`${minutes}m`] : []),
        `${seconds}s`
    ];
    return parts.join(' ');
}

function milliseconds(ms: number | null): string {
    return ms === null ? '-' : `${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms`;
}

function tilde(file: string): string {
    const home = os.homedir();
    return home && file.startsWith(`${home}/`) ? `~${file.slice(home.length)}` : file;
}

/** The statistics as --serve-status prints them. */
export function formatServerStatus(status: ServerStatus, socketPath: string): string {
    const rows: [string, string][] = [
        ['Server', `pid ${status.pid} on ${tilde(socketPath)}`],
        ['Uptime', formatDuration(status.uptimeMs)],
        ['Renders', String(status.renders)],
        ['Render time', status.renderSamples > 0
            ? `mean ${milliseconds(status.renderMeanMs)}, p95 ${milliseconds(status.renderP95Ms)} (last ${status.renderSamples})`
            : '-'],
        ['Abandoned', `${status.abandoned} (the client had gone or its deadline had passed)`],
        ['Timeouts', `${status.clientTimeouts} (answered after the client's deadline)`],
        ['Stale widgets', `${status.staleWidgets} (slow widgets shown from their last output)`],
        ['Queue', `${status.queueDepth} waiting`]
    ];
    const width = Math.max(...rows.map(([label]) => label.length)) + 2;
    const lines = rows.map(([label, value]) => `${label.padEnd(width)}${value}`);
    lines.push('', 'Slowest widgets (mean of recent renders):');
    if (status.slowestWidgets.length === 0) {
        lines.push('  none rendered yet');
    } else {
        const typeWidth = Math.max(...status.slowestWidgets.map(widget => widget.type.length)) + 2;
        for (const widget of status.slowestWidgets) {
            lines.push(`  ${widget.type.padEnd(typeWidth)}${milliseconds(widget.meanMs).padStart(8)}  (${widget.samples} renders)`);
        }
    }
    return `${lines.join('\n')}\n`;
}

/** Runs --serve-status: prints the statistics, or why there are none, and gives the exit code. */
export async function runServeStatus(socketPath: string, json: boolean): Promise<number> {
    const result = await requestServerStatus(socketPath);
    if (!result.ok) {
        process.stderr.write(`ccstatusline: ${result.message}\n`);
        return 1;
    }
    process.stdout.write(json ? `${JSON.stringify(result.status, null, 2)}\n` : formatServerStatus(result.status, socketPath));
    return 0;
}
