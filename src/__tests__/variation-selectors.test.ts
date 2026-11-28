import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    describe,
    expect,
    it
} from 'vitest';

const SRC_DIR = fileURLToPath(new URL('..', import.meta.url));
const VARIATION_SELECTOR_16 = '️';

function sourceFiles(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            return entry.name === '__tests__' ? [] : sourceFiles(fullPath);
        }
        return /\.tsx?$/.test(entry.name) ? [fullPath] : [];
    });
}

function isCommentLine(line: string): boolean {
    const trimmed = line.trimStart();
    return trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*');
}

// U+FE0F turns a narrow character such as U+2744 into emoji. tmux (with
// variation-selector-always-wide) and string-width count that as 2 columns while
// terminals such as Alacritty draw it in 1, so any row holding one draws a
// column short and shifts the tmux pane border beside it. Emoji that are wide
// on their own (🧊 rather than ❄️) measure the same everywhere.
describe('emoji in source strings', () => {
    it('use no variation selector 16', () => {
        const offenders = sourceFiles(SRC_DIR).flatMap(file => fs.readFileSync(file, 'utf8')
            .split('\n')
            .map((line, index) => ({ line, index }))
            .filter(({ line }) => line.includes(VARIATION_SELECTOR_16) && !isCommentLine(line))
            .map(({ line, index }) => `${path.relative(SRC_DIR, file)}:${index + 1}: ${line.trim()}`));

        expect(offenders).toEqual([]);
    });
});
