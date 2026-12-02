import * as fs from 'node:fs';
import * as path from 'node:path';

// Claude Code keeps each subagent's transcript beside the session's, with a
// agent-ID.meta.json that gets "finished": true when the agent ends. A session
// that is killed never sets it, so an agent also counts as gone once neither
// file has been written for a while.

export const ACTIVE_SUBAGENT_IDLE_MS = 10 * 60 * 1000;

// Only the session's own folder: a subagents folder beside the transcripts
// would be shared by every session of the project, so its agents can't be
// told apart without reading each transcript
function getSubagentDirs(transcriptPath: string): string[] {
    const transcriptDir = path.dirname(transcriptPath);
    const transcriptStem = path.parse(transcriptPath).name;
    return [path.join(transcriptDir, transcriptStem, 'subagents')];
}

function modifiedAt(filePath: string): number | null {
    try {
        return fs.statSync(filePath).mtimeMs;
    } catch {
        return null;
    }
}

function isFinished(metaPath: string): boolean {
    try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as { finished?: unknown } | null;
        return meta?.finished === true;
    } catch {
        // A meta file being written reads as unfinished
        return false;
    }
}

/** How many of the session's subagents are running now. */
export function countActiveSubagents(transcriptPath: string, now = Date.now(), idleMs = ACTIVE_SUBAGENT_IDLE_MS): number {
    let active = 0;
    const seen = new Set<string>();

    for (const dir of getSubagentDirs(transcriptPath)) {
        let names: string[];
        try {
            names = fs.readdirSync(dir);
        } catch {
            continue;
        }

        for (const name of names) {
            const match = /^agent-(.+)\.meta\.json$/.exec(name);
            if (!match?.[1] || seen.has(match[1])) {
                continue;
            }
            seen.add(match[1]);

            const metaPath = path.join(dir, name);
            if (isFinished(metaPath)) {
                continue;
            }

            const lastWrite = Math.max(
                modifiedAt(metaPath) ?? 0,
                modifiedAt(path.join(dir, `agent-${match[1]}.jsonl`)) ?? 0
            );
            if (now - lastWrite <= idleMs) {
                active++;
            }
        }
    }

    return active;
}
