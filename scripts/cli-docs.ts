#!/usr/bin/env bun
// Writes the man page, the completions and the README's usage block from
// src/cli/spec.ts (`just cli-docs`).

import {
    readFileSync,
    writeFileSync
} from 'node:fs';

import { cliDocs } from '../src/cli/docs';

for (const [file, text] of Object.entries(cliDocs(readFileSync('README.md', 'utf-8')))) {
    const before = readFileSync(file, 'utf-8');
    if (before !== text) {
        writeFileSync(file, text);
        console.log(`wrote ${file}`);
    }
}
