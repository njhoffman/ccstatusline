#!/usr/bin/env node
import * as module from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';

// The built entry (dist/ccstatusline.js). Claude Code starts a new process for
// every status line draw, and compiling the bundle is a good part of each
// start; Node's compile cache keeps the compiled code between runs (it checks
// each file's contents, so a rebuild just compiles again). It has to be on
// before the rest is imported: static imports are compiled before a module's
// own code runs. NODE_DISABLE_COMPILE_CACHE=1 turns it off, as Node documents.

// --help and the commands go to cli/main.ts without loading the status line,
// and without the compile cache: help writes nothing (help-format v1). Only
// cli/wants.ts, a small chunk, is compiled before the cache can be on; the
// rest of a draw is imported after it, as static imports are compiled before
// a module's own code runs.
const args = process.argv.slice(2);
const { wantsCli } = await import('./cli/wants');
if (wantsCli(args)) {
    const { runCliProcess } = await import('./cli/main');
    process.exitCode = await runCliProcess(args);
} else {
    const enableCompileCache = (module as { enableCompileCache?: (directory?: string) => unknown }).enableCompileCache;
    try {
        enableCompileCache?.(path.join(os.homedir(), '.cache', 'ccstatusline', 'compile-cache'));
    } catch {
        // Without the cache the status line only starts slower
    }
    await import('./ccstatusline');
}
