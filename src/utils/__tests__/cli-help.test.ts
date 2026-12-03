import * as fs from 'node:fs';
import * as path from 'node:path';
import {
    describe,
    expect,
    it
} from 'vitest';

import {
    CLI_ENVIRONMENT,
    CLI_OPTIONS,
    getHelpText,
    wantsHelp
} from '../cli-help';
import { TEST_PROGRESS_MODES } from '../test-progress';

const ROOT = path.resolve(import.meta.dir, '../../..');
const read = (relative: string) => fs.readFileSync(path.join(ROOT, relative), 'utf-8');

// roff writes a dash in an option as \-
const MAN_PAGE = read('docs/ccstatusline.1').replace(/\\-/g, '-');
const ZSH = read('completions/_ccstatusline');
const BASH = read('completions/ccstatusline.bash');
const FLAGS = CLI_OPTIONS.flatMap(option => option.flags);

describe('getHelpText', () => {
    it('lists every option with its argument, and every variable', () => {
        const help = getHelpText('9.9.9');
        expect(help).toContain('ccstatusline 9.9.9');
        for (const option of CLI_OPTIONS) {
            expect(help).toContain(option.flags.join(', ') + (option.argument ? ` ${option.argument}` : ''));
        }
        for (const variable of CLI_ENVIRONMENT) {
            expect(help).toContain(variable.name);
        }
        for (const mode of TEST_PROGRESS_MODES) {
            expect(help).toContain(mode);
        }
    });

    it('keeps its lines within 80 columns', () => {
        for (const line of getHelpText('2.24.1').split('\n')) {
            expect(line.length).toBeLessThanOrEqual(80);
        }
    });
});

describe('wantsHelp', () => {
    it('answers --help and -h anywhere', () => {
        expect(wantsHelp(['--help'])).toBe(true);
        expect(wantsHelp(['--config', 'x.json', '-h'])).toBe(true);
        expect(wantsHelp(['--version'])).toBe(false);
        expect(wantsHelp([])).toBe(false);
    });
});

describe('the man page and completions', () => {
    it.each(FLAGS)('cover %s', (flag) => {
        expect(MAN_PAGE).toContain(flag);
        expect(ZSH).toContain(flag);
        expect(BASH).toContain(flag);
    });

    it.each([...TEST_PROGRESS_MODES, 'next'])('offer the %s test view', (mode) => {
        expect(MAN_PAGE).toMatch(new RegExp(`\\b${mode}\\b`));
        expect(ZSH).toContain(`'${mode}:`);
        expect(BASH).toMatch(new RegExp(`modes='[^']*\\b${mode}\\b`));
    });

    it('the man page documents every variable', () => {
        for (const variable of CLI_ENVIRONMENT) {
            expect(MAN_PAGE).toContain(variable.name);
        }
    });
});
