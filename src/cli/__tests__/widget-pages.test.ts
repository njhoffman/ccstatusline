import {
    describe,
    expect,
    it
} from 'vitest';

import { getFullWidgetCatalog } from '../../utils/widgets';
import {
    renderBash,
    renderZsh
} from '../completion';
import { renderTopic } from '../help';
import {
    runCli,
    type CliIo
} from '../main';
import { PROGRAM } from '../spec';
import {
    widgetRows,
    widgetSummary,
    widgetTopic,
    widgetsTopic
} from '../widget-pages';

const plain = { width: 80, color: false };
const stripAnsi = (text: string) => text.replace(/\x1b\[[0-9;]*m/g, '');
const catalog = getFullWidgetCatalog();

function fakeIo(): CliIo & { stdout: string[]; stderr: string[] } {
    const stdout: string[] = [];
    const stderr: string[] = [];
    return {
        stdout,
        stderr,
        out: text => stdout.push(text),
        err: text => stderr.push(text),
        env: {},
        isTTY: false,
        columns: undefined,
        version: () => Promise.resolve('9.9.9')
    };
}

describe('widget summaries', () => {
    it('cover every widget of the manifest and both layout types', () => {
        expect(catalog.length).toBeGreaterThan(100);
        const types = catalog.map(entry => entry.type);
        expect(types).toContain('separator');
        expect(types).toContain('flex-separator');
        expect(new Set(types).size).toBe(types.length);
    });

    it.each(catalog.map(entry => [entry.type, entry] as const))('%s has a description and a summary that fits line 1', (_type, entry) => {
        expect(entry.description.trim()).not.toBe('');
        const summary = widgetSummary(entry.description);
        expect(summary).not.toBe('');
        expect(summary.length).toBeLessThanOrEqual(70);
        // A summary cut at a word ends in ..., never in a lone period or a comma
        expect(summary.replace(/\.\.\.$/, '')).not.toMatch(/[.,;:]$/);
        expect(summary).not.toContain('\n');
    });

    it('keeps a short description whole, without its period', () => {
        expect(widgetSummary('Shows the model')).toBe('Shows the model');
        expect(widgetSummary('Count of compactions in the session.')).toBe('Count of compactions in the session');
    });

    it('cuts a long one at its first sentence, then a clause outside parentheses, then a word', () => {
        expect(widgetSummary('Shows the effort.\nMore about it on a second line.')).toBe('Shows the effort');
        expect(widgetSummary('Displays the current thinking effort level (low, medium, high, xhigh, max), as Claude Code reports it'))
            .toBe('Displays the current thinking effort level');
        const words = widgetSummary('Shows the tokens the next request would cache again if the prompt cache had gone cold by then');
        expect(words.endsWith('...')).toBe(true);
        expect(words.length).toBeLessThanOrEqual(70);
    });
});

describe('help widgets', () => {
    const topic = widgetsTopic();
    const page = renderTopic(topic, plain);

    it('lists every type once, under its category', () => {
        const groups = topic.argGroups ?? [];
        expect(groups.flatMap(group => group.rows.map(([type]) => type)).sort()).toEqual(catalog.map(entry => entry.type).sort());
        for (const entry of catalog) {
            const group = groups.find(candidate => candidate.rows.some(([type]) => type === entry.type));
            expect(group?.title).toBe(entry.category);
        }
    });

    it('follows help-format v1, its descriptions in one column', () => {
        const [first, ...rest] = page.split('\n\n');
        expect(first).toBe(`${PROGRAM} widgets - ${topic.summary}`);
        expect(rest.map(block => block.split('\n')[0])).toEqual(['Usage:', 'Description:', 'Arguments:', 'Examples:', 'See also:']);
        const argumentLines = (rest[2] ?? '').split('\n').slice(1);
        const columns = new Set(argumentLines.filter(line => /^ {4}\S+ {2,}\S/.test(line)).map(line => /^ {4}\S+ +/.exec(line)?.[0].length));
        expect(columns.size).toBe(1);
        for (const group of topic.argGroups ?? []) {
            expect(argumentLines).toContain(`  ${group.title}`);
        }
        expect(stripAnsi(renderTopic(topic, { width: 80, color: true }))).toBe(page);
    });
});

describe('help widget TYPE', () => {
    it.each(catalog.map(entry => [entry.type, entry] as const))('%s has a help-format v1 page', (type, entry) => {
        const topic = widgetTopic(type);
        expect(topic).not.toBeNull();
        if (!topic) {
            return;
        }
        const page = renderTopic(topic, plain);
        const [first, ...rest] = page.split('\n\n');
        expect(first).toBe(`${PROGRAM} widget ${type} - ${widgetSummary(entry.description)}`);
        const headings = page.split('\n').filter(line => /^\S.*:$/.test(line));
        expect(headings).toEqual(['Usage:', 'Description:', 'Examples:', 'See also:']);
        expect(rest[0]).toBe(`Usage:\n  ${PROGRAM} help widget ${type}`);
        expect(page).toContain(entry.category);
        for (const [line] of topic.examples) {
            expect(line.startsWith(PROGRAM)).toBe(true);
        }
    });

    it('names the metadata keys the editor\'s keys set, and the hide states', () => {
        const page = renderTopic(widgetTopic('git-branch') ?? widgetsTopic(), { width: 200, color: false });
        expect(page).toMatch(/\n {4}linkToRepo +Link to repo \(the l key in the editor\)/);
        expect(page).toMatch(/\n {4}fishStyle +Fish style/);
        expect(page).toMatch(/\n {4}hide +.*no-git: when not in a git repo/);
    });

    it('names the progress bar and threshold keys of a widget that has them', () => {
        const page = renderTopic(widgetTopic('context-percentage') ?? widgetsTopic(), { width: 200, color: false });
        expect(page).toContain('barStyle');
        expect(page).toContain('thresholds');
    });

    it('takes a legacy type for the type it became', () => {
        expect(widgetTopic('git-pr')?.name).toBe('widget git-review');
    });

    it('knows no unknown type', () => {
        expect(widgetTopic('no-such-widget')).toBeNull();
    });
});

describe('runCli', () => {
    it('prints help widgets and help widget TYPE', async () => {
        const list = fakeIo();
        expect(await runCli(['help', 'widgets'], list)).toBe(0);
        expect(list.stdout.join('\n')).toBe(renderTopic(widgetsTopic(), plain));
        const one = fakeIo();
        expect(await runCli(['help', 'widget', 'model'], one)).toBe(0);
        expect(one.stdout.join('\n')).toBe(renderTopic(widgetTopic('model') ?? widgetsTopic(), plain));
        expect(one.stderr).toEqual([]);
    });

    it('prints how to ask for a widget\'s page for help widget alone', async () => {
        const io = fakeIo();
        expect(await runCli(['help', 'widget'], io)).toBe(0);
        expect(io.stdout.join('\n').split('\n')[0]).toBe(`${PROGRAM} widget - The page of a widget type: ${PROGRAM} help widget TYPE`);
    });

    it('refuses an unknown type on stderr with status 1', async () => {
        const io = fakeIo();
        expect(await runCli(['help', 'widget', 'no-such-widget'], io)).toBe(1);
        expect(io.stdout).toEqual([]);
        expect(io.stderr).toEqual([`${PROGRAM}: unknown widget type 'no-such-widget' (${PROGRAM} help widgets lists them)`]);
    });
});

describe('the completions', () => {
    const rows = widgetRows();

    it('offer every widget type after help widget, with its summary in zsh', () => {
        const zsh = renderZsh();
        const fn = /\n_ccstatusline_help_widget\(\) \{\n([^]*?)\n\}/.exec(zsh)?.[1] ?? '';
        expect(fn).toContain('[[ ${words[2]} == widget ]] || return 1');
        for (const [type, summary] of rows) {
            expect(fn).toContain(`'${type}:${summary.replace(/'/g, '\'\\\'\'')}'`);
        }
        expect(zsh).toContain('\'2:widget type:_ccstatusline_help_widget\'');
    });

    it('offer every widget type after help widget in bash', () => {
        const words = /\[\[ \$\{COMP_WORDS\[2\]\} == widget \]\] && mapfile -t COMPREPLY < <\(compgen -W '([^']*)'/.exec(renderBash())?.[1]?.split(' ');
        expect(words).toEqual(rows.map(([type]) => type));
    });
});
