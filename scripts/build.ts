// Builds dist/ for Node 20+: src/bin.ts becomes dist/ccstatusline.js, with
// the TUI and other lazily imported code in chunks beside it.
//
// The status line starts a Node process for every draw, so the build keeps
// what that process loads small: whitespace and syntax are minified, and
// zod's translated error messages are left out. Identifiers keep their names,
// for readable stack traces: shortening them measured no faster. zod
// exports all of its locales from its main module and nothing here uses them;
// its English messages come from their own module and stay.

import type { BunPlugin } from 'bun';
import {
    chmodSync,
    copyFileSync
} from 'node:fs';

const withoutZodLocales: BunPlugin = {
    name: 'without-zod-locales',
    setup(build) {
        build.onResolve({ filter: /\/locales\/index\.js$/ }, args => (
            args.importer.includes('/node_modules/zod/') ? { path: 'zod-locales', namespace: 'without-zod-locales' } : undefined
        ));
        build.onLoad({ filter: /.*/, namespace: 'without-zod-locales' }, () => ({ contents: 'export {};', loader: 'js' }));
    }
};

const result = await Bun.build({
    entrypoints: ['src/bin.ts'],
    outdir: 'dist',
    naming: { entry: 'ccstatusline.[ext]', chunk: 'ccstatusline-[hash].[ext]' },
    target: 'node',
    format: 'esm',
    splitting: true,
    minify: { whitespace: true, syntax: true, identifiers: false },
    plugins: [withoutZodLocales]
});

if (!result.success) {
    for (const log of result.logs) {
        console.error(log);
    }
    process.exit(1);
}

// The render server's client, a shell script, sits beside the entry it runs
const client = 'dist/ccstatusline-client';
copyFileSync('src/ccstatusline-client', client);
chmodSync(client, 0o755);
