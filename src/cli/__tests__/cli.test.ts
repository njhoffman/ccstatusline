import type * as childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import {
    describe,
    expect,
    it
} from 'vitest';

import { DEV_RELOAD_CHILD_ARG_PREFIX } from '../../utils/dev-reload';
import { GIT_REVIEW_REFRESH_FLAG } from '../../utils/git-review-cache';
import { SERVE_FLAG } from '../../utils/render-server';
import { TEST_PROGRESS_MODES } from '../../utils/test-progress';
import { TEST_VIEW_FLAG } from '../../utils/test-view';
import { USAGE_REFRESH_FLAG } from '../../utils/usage-refresh';
import {
    renderBash,
    renderZsh
} from '../completion';
import { cliDocs } from '../docs';
import {
    helpColor,
    helpWidth,
    renderHelp,
    renderTopic
} from '../help';
import {
    quietOnClosedPipe,
    runCli,
    type CliIo
} from '../main';
import { renderManpage } from '../manpage';
import {
    COMMANDS,
    ENVIRONMENT_TOPIC,
    MAIN,
    PROGRAM,
    TOPICS,
    switchLabel,
    type Command,
    type Completer,
    type Row,
    type Topic
} from '../spec';
import {
    INTERNAL_DEV_RELOAD_CHILD_PREFIX,
    INTERNAL_REFRESH_SWITCH,
    INTERNAL_USAGE_REFRESH_SWITCH,
    KNOWN_SWITCHES,
    findUnknownSwitch,
    splitValueSwitches,
    wantsCli
} from '../wants';
import {
    widgetRows,
    widgetsTopic
} from '../widget-pages';

// Other suites mock child_process globally under Bun: the real one, as git-conflicts.test.ts takes it
const require = createRequire(import.meta.url);
const { spawnSync } = require('node:child_process') as typeof childProcess;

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
            const forms = (line.slice(2).split(/ {2,}/)[0] ?? '').split(', ').map(f => f.replace(/(\[=|[= ]).*/, ''));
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

/** The words a zsh completion helper function offers, every group's. */
function zshWords(script: string, fn: string): string[] {
    const body = new RegExp(`\\n${fn}\\(\\) \\{\\n([^]*?)\\n\\}`).exec(script)?.[1] ?? '';
    const lists = [...body.matchAll(/local -a \w+=\((.*)\)/g)].map(m => m[1] ?? '').join(' ');
    return [...lists.matchAll(/'((?:[^'\\:]|\\.)+):/g)].map(m => m[1] ?? '');
}

/** The literal words a completer offers, with their descriptions. */
function completerRows(completer: Completer | undefined): Row[] {
    if (completer?.kind === 'words') {
        return completer.words;
    }
    if (completer?.kind === 'groups') {
        return completer.groups.flatMap(group => group.words);
    }
    return [];
}

/** Every literal word the completions offer: switch values and operands, with their descriptions. */
const OFFERED: Row[] = ALL.flatMap(command => [
    ...command.switches.flatMap(option => completerRows(option.complete)),
    ...completerRows(command.operand)
]);

function topicNamed(name: string): Topic {
    const topic = TOPICS.find(t => t.name === name);
    if (!topic) {
        throw new Error(`no topic ${name}`);
    }
    return topic;
}

/** Whether a line parses as shell, the way it would be pasted. */
function parses(line: string): boolean {
    return spawnSync('bash', ['-n'], { input: `${line}\n` }).status === 0;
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
        for (const [line, text] of command.examples) {
            expect(line === PROGRAM || line.startsWith(`${PROGRAM} `)).toBe(true);
            expect(parses(line)).toBe(true);
            expect(text).not.toBe('');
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
            expect(labels.split(/, |\[?=| /)).toContain(flag);
        }
        const views = /\(([^()]*)\)$/.exec(switchEntry(renderHelp(MAIN, plain), '--test-view').replace(/\s+/g, ' '))?.[1]?.split(', ');
        expect(views).toEqual([...TEST_PROGRESS_MODES, 'next', 'toggle']);
    });

    it('has only Usage, Commands, Switches and Examples at the top, then the pointer to the commands', () => {
        const blocks = renderHelp(MAIN, plain).split('\n\n');
        expect(blocks.slice(1).map(block => block.split('\n')[0])).toEqual([
            'Usage:',
            'Commands:',
            'Switches:',
            'Examples:',
            `Run ${PROGRAM} COMMAND --help for details.`
        ]);
    });

    it('spells --test-view with its optional value the same in Usage and Switches', () => {
        const help = renderHelp(MAIN, plain);
        expect(help).toContain(`\n  ${PROGRAM} --test-view[=VIEW] [--global] [-t PANE]\n`);
        expect(switchEntry(help, '--test-view')).toMatch(/^ {2}--test-view\[=VIEW\] {2,}\S/);
        expect(switchEntry(help, '--config')).toMatch(/^ {2}--config=FILE {2,}\S/);
        expect(switchEntry(help, '-t')).toMatch(/^ {2}-t PANE {2,}\S/);
        expect(help).not.toContain('--test-view [VIEW]');
        expect(help).not.toContain('--test-view=VIEW');
    });

    it('colors the Usage lines: names in the accent color, placeholders dim, brackets plain', () => {
        const colored = renderHelp(MAIN, { width: 80, color: true });
        const usage = colored.split('\n').find(line => stripAnsi(line).startsWith(`  ${PROGRAM} --test-view`)) ?? '';
        expect(usage).toContain(`\x1b[38;5;74m${PROGRAM}\x1b[0m`);
        expect(usage).toContain('\x1b[38;5;74m--test-view\x1b[0m[=\x1b[2mVIEW\x1b[0m]');
        expect(usage).toContain('\x1b[2mPANE\x1b[0m');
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

describe('completion data', () => {
    const zsh = renderZsh();

    it('offers some words', () => {
        expect(OFFERED.length).toBeGreaterThan(10);
    });

    it.each(OFFERED.map(([word, text]) => [word, text] as const))('%s has a summary and a page whose line 1 is it', (word, text) => {
        expect(text).not.toBe('');
        expect(text.length).toBeLessThanOrEqual(70);
        expect(text).not.toMatch(/\.$/);
        const command = COMMANDS.find(c => c.name === word);
        const topic = TOPICS.find(t => t.name === word);
        expect(Boolean(command) !== Boolean(topic)).toBe(true);
        const page = command ? renderHelp(command, plain) : renderTopic(topicNamed(word), plain);
        expect(page.split('\n')[0]).toBe(`${PROGRAM} ${word} - ${text}`);
    });

    it('offers every topic somewhere, and help offers every command and topic', () => {
        const offered = new Set(OFFERED.map(([word]) => word));
        for (const topic of TOPICS) {
            expect(offered.has(topic.name)).toBe(true);
        }
        expect(zshWords(zsh, `_${PROGRAM}_help_args`)).toEqual([...COMMANDS.map(c => c.name), ...TOPICS.map(t => t.name)]);
    });

    it('names no topic after a command, so help TOPIC is never ambiguous', () => {
        for (const topic of TOPICS) {
            expect(COMMANDS.map(c => c.name)).not.toContain(topic.name);
        }
    });

    it.each(TOPICS.map(topic => [topic.name, topic] as const))('the page of %s follows help-format v1', (_name, topic) => {
        const page = renderTopic(topic, plain);
        const [first, ...rest] = page.split('\n\n');
        expect(first).toBe(`${PROGRAM} ${topic.name} - ${topic.summary}`);
        expect(rest.map(block => block.split('\n')[0])).toEqual([
            'Usage:',
            'Description:',
            ...(topic.args ?? topic.argGroups ? ['Arguments:'] : []),
            ...(topic.environment ? ['Environment:'] : []),
            ...(topic.files ? ['Files:'] : []),
            'Examples:',
            ...(topic.seeAlso ? ['See also:'] : [])
        ]);
        for (const block of rest) {
            const table = ['Arguments:', 'Environment:', 'Files:'].includes(block.split('\n')[0] ?? '');
            for (const line of block.split('\n').slice(1)) {
                expect(line).toMatch(table ? /^ {2}\S|^ {3,}\S/ : /^( {2}| {6})\S/);
            }
        }
        expect(topic.examples.length).toBeGreaterThanOrEqual(2);
        expect(topic.examples.length).toBeLessThanOrEqual(5);
        for (const [line, text] of topic.examples) {
            expect(line.startsWith(`${PROGRAM} `)).toBe(true);
            expect(parses(line)).toBe(true);
            expect(page).toContain(`\n  ${line}\n      ${text}`);
        }
        for (const line of topic.usage) {
            expect(line.startsWith(`${PROGRAM} `)).toBe(true);
        }
        expect(stripAnsi(renderTopic(topic, { width: 80, color: true }))).toBe(page);
        for (const width of [60, 100]) {
            const lines = renderTopic(topic, { width, color: false }).split('\n').slice(1);
            const whole = new Set([...topic.examples.map(([line]) => `  ${line}`), ...topic.usage.map(line => `  ${line}`)]);
            // a word longer than its column stays whole, on a line of its own
            for (const line of lines.filter(l => !whole.has(l) && /\S \S/.test(l.trim()))) {
                expect(line.length).toBeLessThanOrEqual(width);
            }
        }
    });

    const hasZpty = spawnSync('zsh', ['-fc', 'zmodload zsh/zpty'], { stdio: 'ignore' }).status === 0;
    const capture = path.join(import.meta.dir, 'zsh-capture.zsh');

    /** The matches zsh offers for a line, by their completion tag. */
    function offeredByTag(line: string): Record<string, string[]> {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-zsh-'));
        try {
            fs.writeFileSync(path.join(dir, '_ccstatusline'), zsh);
            const out = path.join(dir, 'out');
            spawnSync('zsh', ['-f', capture, dir, line, out], { stdio: 'ignore', timeout: 15000, env: { ...process.env, SHELL_HISTORY: 'off', HISTFILE: '' } });
            const tags: Record<string, Set<string>> = {};
            for (const entry of (fs.existsSync(out) ? fs.readFileSync(out, 'utf-8') : '').split('\n').filter(Boolean)) {
                const [tag = '', word = ''] = entry.split('\t');
                (tags[tag] ??= new Set()).add(word);
            }
            return Object.fromEntries(Object.entries(tags).map(([tag, set]) => [tag, [...set].sort()]));
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }

    const mainSwitches = MAIN.switches.filter(option => !option.after).flatMap(option => [option.short ? `-${option.short}` : '', option.long ? `--${option.long}` : '']).filter(Boolean).sort();

    it.skipIf(!hasZpty).each([
        ['ccstatusline ', { commands: COMMANDS.map(c => c.name).sort() }],
        ['ccstatusline -', { options: mainSwitches }],
        ['ccstatusline help ', { commands: COMMANDS.map(c => c.name).sort(), topics: TOPICS.map(t => t.name).sort() }],
        ['ccstatusline completion ', { shells: ['bash', 'zsh'] }],
        ['ccstatusline help widget ', { widgets: widgetRows().map(([type]) => type).sort() }],
        ['ccstatusline doctor -', { options: ['--help', '--prune', '-h'] }],
        ['ccstatusline --test-view ', { views: TOPICS.filter(t => t.usage[0]?.includes('--test-view')).map(t => t.name).sort() }],
        ['ccstatusline --test-view right -', { options: ['--global', '-t'] }],
        ['ccstatusline --test-view=right -', { options: ['--global', '-t'] }]
    ] as const)('zsh completes "%s" in groups of their own', (line, want) => {
        expect(offeredByTag(line)).toEqual(want);
    }, 20000);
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
            expect(io.stderr.join('')).toMatch(args[0] === 'help' ? /unknown command or topic 'bogus'/ : /unknown command 'bogus'/);
        }
    });

    it.each(TOPICS.map(topic => topic.name))('prints the page of the topic %s for help %s', async (name) => {
        const io = fakeIo();
        expect(await runCli(['help', name], io)).toBe(0);
        expect(io.stderr).toEqual([]);
        // help widgets lists the widget types too, which only it loads
        expect(io.stdout.join('\n')).toBe(renderTopic(name === 'widgets' ? widgetsTopic() : topicNamed(name), plain));
    });

    it('refuses an unknown switch on stderr with status 2', async () => {
        for (const args of [['--verison'], ['--hepl'], ['--config', 'x.json', '-x'], ['--test-view', 'right', '--globl']]) {
            const io = fakeIo();
            expect(await runCli(args, io)).toBe(2);
            expect(io.stdout).toEqual([]);
            expect(io.stderr).toEqual([`${PROGRAM}: unknown switch: ${args.at(-1) ?? ''}`, `Run ${PROGRAM} --help for usage.`]);
        }
    });

    it('prints the help even beside an unknown switch', async () => {
        const io = fakeIo();
        expect(await runCli(['--bogus', '--help'], io)).toBe(0);
        expect(io.stdout.join('\n')).toBe(renderHelp(MAIN, plain));
    });

    it('takes a topic only after help', async () => {
        for (const args of [['right'], ['right', '--help'], ['zsh', '-h']]) {
            const io = fakeIo();
            expect(await runCli(args, io)).toBe(1);
            expect(io.stdout).toEqual([]);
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

    it('takes an unknown switch, to refuse it', () => {
        for (const args of [['--verison'], ['--hepl'], ['-v'], ['--'], ['--config', 'x.json', '--bogus'], ['--config=x.json', '--bogus'], ['--hook', '-x'], ['--serve=1'], ['--version=2'], ['--test-view', 'right', '-t', '%1', '--globl']]) {
            expect(wantsCli(args)).toBe(true);
        }
    });

    it('knows every switch the help documents, and only those', () => {
        const documented = MAIN.switches.flatMap(option => [option.short ? `-${option.short}` : '', option.long ? `--${option.long}` : '']).filter(Boolean);
        expect([...KNOWN_SWITCHES].sort()).toEqual(documented.sort());
    });

    it('knows the internal switches by the names their code uses', () => {
        expect(INTERNAL_REFRESH_SWITCH).toBe(GIT_REVIEW_REFRESH_FLAG);
        expect(INTERNAL_USAGE_REFRESH_SWITCH).toBe(USAGE_REFRESH_FLAG);
        expect(INTERNAL_DEV_RELOAD_CHILD_PREFIX).toBe(DEV_RELOAD_CHILD_ARG_PREFIX);
    });

    it('finds no unknown switch in what the status line and the editor are started with', () => {
        for (const args of [
            [],
            ['-'],
            ['--config', '-odd-name.json'],
            ['--config=--odd.json'],
            ['--test-view=next', '--global', '-t', '%1'],
            [GIT_REVIEW_REFRESH_FLAG, '/tmp/-x', 'checks', '/tmp/lock'],
            [USAGE_REFRESH_FLAG, 'usage', '1767100000', 'sessionUsage,weeklyUsage'],
            [USAGE_REFRESH_FLAG, 'profile', 'email', '0123456789abcdef', 'owner'],
            [`${DEV_RELOAD_CHILD_ARG_PREFIX}${'a'.repeat(64)}`, '--config', 'x.json']
        ]) {
            expect(findUnknownSwitch(args)).toBeUndefined();
            expect(wantsCli(args)).toBe(false);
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
        for (const [variable] of ENVIRONMENT_TOPIC.environment ?? []) {
            expect(man).toContain(variable);
        }
        for (const command of COMMANDS) {
            expect(man).toContain(`.SS ${command.name}`);
        }
        for (const topic of TOPICS) {
            expect(man).toContain(`.SS ${topic.name}\n${topic.summary}.`);
        }
    });

    it('the man page keeps what top-level help leaves out, and no path into the repository', () => {
        const man = renderManpage();
        for (const section of ['DESCRIPTION', 'ENVIRONMENT', 'FILES', 'SEE ALSO']) {
            expect(man).toContain(`\n.SH ${section}\n`);
        }
        const seeAlso = man.slice(man.indexOf('.SH SEE ALSO\n')).split('\n')[1] ?? '';
        for (const entry of seeAlso.replace(/\\-/g, '-').split(', ')) {
            expect(entry).toMatch(/^[\w-]+\(\d\)$|^ccstatusline |^https:\/\//);
        }
    });
});

describe('an unknown switch from the entry', () => {
    const entry = path.join(ROOT, 'src/bin.ts');

    // Piped, as Claude Code runs it: it must not render
    it('fails with status 2 and renders nothing', () => {
        const payload = JSON.stringify({ model: { id: 'claude-sonnet-4-5-20250929' }, transcript_path: 'none.jsonl' });
        const result = spawnSync(process.execPath, [entry, '--verison'], { encoding: 'utf-8', input: payload, env: { ...process.env, NO_COLOR: '1' } });
        expect(result.status).toBe(2);
        expect(result.stdout).toBe('');
        expect(result.stderr).toBe(`${PROGRAM}: unknown switch: --verison\nRun ${PROGRAM} --help for usage.\n`);
    });
});

describe('a reader that goes before the output', () => {
    const entry = path.join(ROOT, 'src/bin.ts');

    // The reader exits before the command writes, so every write meets a
    // closed pipe, as the rest of ccstatusline --help | head -1 does once
    // head has its line
    it.each([
        ['--help'],
        ['help', 'widgets'],
        ['help', 'widget', 'git-branch'],
        ['completion', 'zsh'],
        ['manpage'],
        ['doctor']
    ].map(args => [args.join(' '), args] as const))('ccstatusline %s stops quietly', (_name, args) => {
        const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-epipe-'));
        try {
            const result = spawnSync('bash', ['-c', '(sleep 0.5; exec "$@") | true; exit "${PIPESTATUS[0]}"', 'bash', process.execPath, entry, ...args], {
                encoding: 'utf-8',
                timeout: 20000,
                env: { ...process.env, HOME: home, NO_COLOR: '1', CLAUDE_CONFIG_DIR: path.join(home, '.claude'), XDG_BIN_HOME: path.join(home, 'bin') }
            });
            expect(result.stderr).toBe('');
            // doctor's own status: the scratch home has no install
            expect(result.status).toBe(args[0] === 'doctor' ? 1 : 0);
        } finally {
            fs.rmSync(home, { recursive: true, force: true });
        }
    }, 30000);

    it('writes nothing more once the pipe has closed, and lets other errors through', () => {
        const stream = new EventEmitter() as EventEmitter & { written: string[]; write: (text: string) => boolean };
        stream.written = [];
        stream.write = (text: string) => {
            stream.written.push(text);
            return true;
        };
        const out = quietOnClosedPipe(stream as unknown as NodeJS.WritableStream);
        out('one');
        stream.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
        out('two');
        expect(stream.written).toEqual(['one\n']);
        expect(() => stream.emit('error', Object.assign(new Error('write EIO'), { code: 'EIO' }))).toThrow('write EIO');
    });
});

describe('help speed', () => {
    const entry = path.join(ROOT, 'src/bin.ts');

    const cases: [string, string[]][] = [
        [`${PROGRAM} --help`, ['--help']],
        ...COMMANDS.map((command): [string, string[]] => [`${PROGRAM} ${command.name} --help`, [command.name, '--help']]),
        ...['right', 'zsh'].map((topic): [string, string[]] => [`${PROGRAM} help ${topic}`, ['help', topic]]),
        [`${PROGRAM} help widgets`, ['help', 'widgets']],
        [`${PROGRAM} help widget git-branch`, ['help', 'widget', 'git-branch']]
    ];

    it.each(cases)('%s takes under 2 s (a warning over 300 ms)', (name, args) => {
        const started = performance.now();
        const result = spawnSync(process.execPath, [entry, ...args], { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NO_COLOR: '1' } });
        const took = performance.now() - started;
        expect(result.status).toBe(0);
        expect(result.stdout.startsWith(PROGRAM)).toBe(true);
        if (took > 300) {
            console.warn(`${name} took ${Math.round(took)} ms (over 300)`);
        }
        expect(took).toBeLessThan(2000);
    });
});
