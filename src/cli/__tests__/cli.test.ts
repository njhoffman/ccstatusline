import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
    describe,
    expect,
    it
} from 'vitest';

import { SERVE_FLAG } from '../../utils/render-server';
import { TEST_PROGRESS_MODES } from '../../utils/test-progress';
import { TEST_VIEW_FLAG } from '../../utils/test-view';
import {
    renderBash,
    renderZsh
} from '../completion';
import { cliDocs } from '../docs';
import {
    helpColor,
    helpWidth,
    renderHelp
} from '../help';
import {
    runCli,
    type CliIo
} from '../main';
import { renderManpage } from '../manpage';
import {
    COMMANDS,
    MAIN,
    PROGRAM,
    switchLabel,
    type Command
} from '../spec';
import {
    splitValueSwitches,
    wantsCli
} from '../wants';

const ROOT = path.resolve(import.meta.dir, '../../..');
const ALL: Command[] = [MAIN, ...COMMANDS];
const SECTIONS = ['Usage', 'Description', 'Commands', 'Arguments', 'Switches', 'Environment', 'Files', 'Examples', 'See also'];
const plain = { width: 80, color: false };
const stripAnsi = (text: string) => text.replace(/\x1b\[[0-9;]*m/g, '');

function fakeIo(env: NodeJS.ProcessEnv = {}): CliIo & { stdout: string[]; stderr: string[] } {
    const stdout: string[] = [];
    const stderr: string[] = [];
    return {
        stdout,
        stderr,
        out: text => stdout.push(text),
        err: text => stderr.push(text),
        env,
        isTTY: false,
        columns: undefined,
        version: () => Promise.resolve('9.9.9')
    };
}

/** A switch's entry in a help's Switches section, cut the way ~/.shell/scripts/fzf-tab-preview does. */
function switchEntry(help: string, form: string): string {
    const out: string[] = [];
    let inSwitches = false;
    let on = false;
    for (const line of help.split('\n')) {
        if (/^[^ \t].*:$/.test(line)) {
            inSwitches = line === 'Switches:';
            on = false;
            continue;
        }
        if (!inSwitches) {
            continue;
        }
        if (/^ {2}[^ ]/.test(line)) {
            const forms = (line.slice(2).split(/ {2,}/)[0] ?? '').split(', ').map(f => f.replace(/[= ].*/, ''));
            on = forms.includes(form);
        }
        if (line === '') {
            on = false;
        }
        if (on) {
            out.push(line);
        }
    }
    return out.join('\n');
}

/** The words a zsh completion helper function offers. */
function zshWords(script: string, fn: string): string[] {
    const body = new RegExp(`${fn}\\(\\) \\{\\n\\s+local -a words=\\((.*)\\)`).exec(script)?.[1] ?? '';
    return [...body.matchAll(/'((?:[^'\\:]|\\.)+):/g)].map(m => m[1] ?? '');
}

describe('the help', () => {
    it.each(ALL.map(command => [command.name, command] as const))('of %s follows help-format v1', (_name, command) => {
        const help = renderHelp(command, plain);
        const [first, ...rest] = help.split('\n\n');
        const name = command === MAIN ? PROGRAM : `${PROGRAM} ${command.name}`;
        expect(first).toBe(`${name} - ${command.summary}`);
        expect(command.summary.length).toBeLessThanOrEqual(70);
        expect(command.summary).not.toMatch(/\.$/);

        const headings = rest.map(block => block.split('\n')[0] ?? '').filter(line => line.endsWith(':'));
        expect(headings[0]).toBe('Usage:');
        const order = headings.map(heading => SECTIONS.indexOf(heading.slice(0, -1)));
        expect(order).not.toContain(-1);
        expect([...order].sort((a, b) => a - b)).toEqual(order);
        for (const block of rest.filter(b => b.endsWith(':') || b.split('\n')[0]?.endsWith(':'))) {
            for (const line of block.split('\n').slice(1)) {
                expect(line).toMatch(/^ {2}\S/.test(line) ? /^ {2}\S/ : /^ {3,}\S/);
            }
        }
        expect(help).not.toMatch(/\n\n\n/);
        if (command === MAIN) {
            expect(rest.at(-1)).toBe(`Run ${PROGRAM} COMMAND --help for details.`);
        } else {
            expect(help).toContain(`Switches:\n${command.switches.length ? '' : `  Global switches: ${PROGRAM} --help`}`);
        }
    });

    it.each(ALL.map(command => [command.name, command] as const))('of %s has 1 to 5 examples that start with the program', (_name, command) => {
        expect(command.examples.length).toBeGreaterThanOrEqual(1);
        expect(command.examples.length).toBeLessThanOrEqual(5);
        for (const [line] of command.examples) {
            expect(line).toContain(PROGRAM);
        }
        for (const line of command.usage) {
            expect(line.startsWith(PROGRAM)).toBe(true);
        }
    });

    it('lists every command in the top-level Commands with its summary', () => {
        const help = renderHelp(MAIN, plain);
        for (const command of COMMANDS) {
            expect(help).toMatch(new RegExp(`\\n  ${command.name} +${command.summary.replace(/[()]/g, '\\$&')}\\n`));
        }
    });

    it('names every switch the code reads', () => {
        const labels = MAIN.switches.map(switchLabel).join(', ');
        for (const flag of ['--config', '--hook', SERVE_FLAG, TEST_VIEW_FLAG, '--global', '-t', '--version', '--help', '-h']) {
            expect(labels.split(/, |=| /)).toContain(flag);
        }
        for (const mode of TEST_PROGRESS_MODES) {
            expect(renderHelp(MAIN, plain)).toContain(`\n  ${mode} `);
        }
    });

    it('lets fzf-tab-preview cut out each switch', () => {
        const help = renderHelp(MAIN, plain);
        for (const option of MAIN.switches) {
            for (const form of [option.short ? `-${option.short}` : null, option.long ? `--${option.long}` : null]) {
                if (form) {
                    const entry = switchEntry(help, form);
                    expect(entry.startsWith(`  ${switchLabel(option)}`)).toBe(true);
                }
            }
        }
    });

    it('keeps its lines in the width, but for line 1, usage, example commands and long words', () => {
        for (const width of [60, 80, 100]) {
            for (const command of ALL) {
                const examples = new Set([...command.examples.map(([line]) => `  ${line}`), ...command.usage.map(line => `  ${line}`)]);
                // line 1 is never wrapped, and neither is a word longer than its column
                for (const line of renderHelp(command, { width, color: false }).split('\n').slice(1)) {
                    if (!examples.has(line) && /\S \S/.test(line.trim())) {
                        expect(line.length).toBeLessThanOrEqual(width);
                    }
                }
            }
        }
    });

    it('has the same layout in color', () => {
        for (const command of ALL) {
            const colored = renderHelp(command, { width: 80, color: true });
            expect(colored).toContain('\x1b[');
            expect(stripAnsi(colored)).toBe(renderHelp(command, plain));
        }
    });

    it('takes its width from FZF_PREVIEW_COLUMNS, COLUMNS, the terminal, at most 100', () => {
        expect(helpWidth({ FZF_PREVIEW_COLUMNS: '60', COLUMNS: '120' }, 90)).toBe(60);
        expect(helpWidth({ COLUMNS: '70' }, 90)).toBe(70);
        expect(helpWidth({}, 90)).toBe(90);
        expect(helpWidth({}, 200)).toBe(100);
        expect(helpWidth({}, undefined)).toBe(80);
        expect(helpWidth({ COLUMNS: 'x' }, undefined)).toBe(80);
    });

    it('is in color on a terminal or with CLICOLOR_FORCE, never with NO_COLOR', () => {
        expect(helpColor({}, true)).toBe(true);
        expect(helpColor({}, false)).toBe(false);
        expect(helpColor({ CLICOLOR_FORCE: '1' }, false)).toBe(true);
        expect(helpColor({ CLICOLOR_FORCE: '0' }, false)).toBe(false);
        expect(helpColor({ NO_COLOR: '1', CLICOLOR_FORCE: '1' }, true)).toBe(false);
    });
});

describe('allowed values', () => {
    const zsh = renderZsh();
    const bash = renderBash();

    it.each(ALL.flatMap(command => command.switches.filter(option => option.values).map(option => [`${command.name} ${switchLabel(option)}`, command, option] as const)))(
        '%s: the help names exactly what the completions offer',
        (_name, command, option) => {
            const entry = switchEntry(renderHelp(command, plain), `--${option.long ?? ''}`).replace(/\s+/g, ' ');
            const named = (/\(([^()]*)\)$/.exec(entry)?.[1] ?? '').split(', ');
            expect(named).toEqual(option.values);
            expect(zshWords(zsh, `_${PROGRAM}_${(option.long ?? '').replace(/-/g, '_')}`)).toEqual(named);
            const bashViews = /local views='([^']*)'/.exec(bash)?.[1]?.split(' ');
            expect(bashViews).toEqual(named);
        }
    );

    it.each(COMMANDS.filter(command => command.operand?.kind === 'words').map(command => [command.name, command] as const))(
        '%s: the help\'s arguments are what the completions offer',
        (_name, command) => {
            const offered = zshWords(zsh, `_${PROGRAM}_${command.name}_args`);
            const bashCase = new RegExp(`\\n {4}${command.name}\\) .*compgen -W '([^']*)'`).exec(bash)?.[1]?.split(' ').filter(word => !word.startsWith('-'));
            expect(bashCase).toEqual(offered);
            const help = renderHelp(command, plain);
            for (const word of offered) {
                expect(help).toMatch(new RegExp(`\\b${word}\\b`));
            }
            if (command.name === 'completion') {
                expect(command.args?.map(([label]) => label)).toEqual(offered);
            }
        }
    );
});

describe('runCli', () => {
    it.each(COMMANDS.map(command => command.name))('prints the same for %s --help, %s -h and help %s', async (name) => {
        const outputs: string[] = [];
        for (const args of [[name, '--help'], [name, '-h'], ['help', name]]) {
            const io = fakeIo();
            expect(await runCli(args, io)).toBe(0);
            expect(io.stderr).toEqual([]);
            outputs.push(io.stdout.join('\n'));
        }
        expect(new Set(outputs).size).toBe(1);
    });

    it('prints the top-level help for --help, -h and help', async () => {
        for (const args of [['--help'], ['-h'], ['help'], ['--config', 'x.json', '--help']]) {
            const io = fakeIo();
            expect(await runCli(args, io)).toBe(0);
            expect(io.stdout.join('\n')).toBe(renderHelp(MAIN, plain));
        }
    });

    it('refuses an unknown command on stderr', async () => {
        for (const args of [['bogus'], ['bogus', '--help'], ['help', 'bogus']]) {
            const io = fakeIo();
            expect(await runCli(args, io)).toBe(1);
            expect(io.stdout).toEqual([]);
            expect(io.stderr.join('')).toContain('unknown command \'bogus\'');
        }
    });

    it('prints the completions and the man page, and refuses other shells', async () => {
        for (const [shell, script] of [['zsh', renderZsh()], ['bash', renderBash()]] as const) {
            const io = fakeIo();
            expect(await runCli(['completion', shell], io)).toBe(0);
            expect(`${io.stdout.join('\n')}\n`).toBe(script);
        }
        for (const args of [['completion'], ['completion', 'fish'], ['completion', 'zsh', 'x'], ['manpage', 'x']]) {
            const io = fakeIo();
            expect(await runCli(args, io)).toBe(1);
            expect(io.stderr.join('')).toContain('Usage:');
        }
        const io = fakeIo();
        expect(await runCli(['manpage'], io)).toBe(0);
        expect(`${io.stdout.join('\n')}\n`).toBe(renderManpage('9.9.9'));
    });
});

describe('wantsCli', () => {
    it('leaves the status line, the editor and the switches alone', () => {
        for (const args of [[], ['--config', 'x.json'], ['--hook'], ['--serve'], ['--test-view', 'right', '-t', '%1'], ['--version'], ['--internal-refresh-git-review-cache', '/tmp', 'checks', '/tmp/lock']]) {
            expect(wantsCli(args)).toBe(false);
        }
    });

    it('takes --help, -h and a word first', () => {
        for (const args of [['--help'], ['-h'], ['--test-view', '-h'], ['help'], ['completion', 'zsh'], ['bogus']]) {
            expect(wantsCli(args)).toBe(true);
        }
    });

    it('splits --config=FILE and --test-view=VIEW', () => {
        expect(splitValueSwitches(['--config=a=b.json', '--test-view=next', '--global', '-t', '%1'])).toEqual(['--config', 'a=b.json', '--test-view', 'next', '--global', '-t', '%1']);
        expect(splitValueSwitches(['--hook'])).toEqual(['--hook']);
    });
});

describe('the files made from the spec', () => {
    const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf-8');

    it.each(Object.entries(cliDocs(readme)))('%s is up to date (just cli-docs writes it)', (file, text) => {
        expect(fs.readFileSync(path.join(ROOT, file), 'utf-8')).toBe(text);
    });

    it('the completions parse', () => {
        expect(spawnSync('zsh', ['-n', path.join(ROOT, 'completions/_ccstatusline')]).status).toBe(0);
        expect(spawnSync('bash', ['-n', path.join(ROOT, 'completions/ccstatusline.bash')]).status).toBe(0);
    });

    it('the man page has every switch, variable and command', () => {
        const man = renderManpage().replace(/\\-/g, '-');
        for (const option of MAIN.switches) {
            expect(man).toContain(option.long ? `--${option.long}` : `-${option.short ?? ''}`);
        }
        for (const [variable] of MAIN.environment ?? []) {
            expect(man).toContain(variable);
        }
        for (const command of COMMANDS) {
            expect(man).toContain(`.SS ${command.name}`);
        }
    });
});

describe('help speed', () => {
    const entry = path.join(ROOT, 'src/bin.ts');

    const cases: [string, string[]][] = [[PROGRAM, []], ...COMMANDS.map((command): [string, string[]] => [`${PROGRAM} ${command.name}`, [command.name]])];

    it.each(cases)('%s --help takes under 2 s (a warning over 300 ms)', (_name, args) => {
        const started = performance.now();
        const result = spawnSync(process.execPath, [entry, ...args, '--help'], { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NO_COLOR: '1' } });
        const took = performance.now() - started;
        expect(result.status).toBe(0);
        expect(result.stdout.startsWith(PROGRAM)).toBe(true);
        if (took > 300) {
            console.warn(`ccstatusline ${[...args, '--help'].join(' ')} took ${Math.round(took)} ms (over 300)`);
        }
        expect(took).toBeLessThan(2000);
    });
});
