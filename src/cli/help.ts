import {
    MAIN,
    PROGRAM,
    switchLabel,
    switchText,
    type Command,
    type Row,
    type Topic
} from './spec';

// --help in help-format v1: line 1 NAME [SUB] - summary, then Usage,
// Description, Commands, Arguments, Switches, Environment, Files, Examples and
// See also, each heading at column 0 and its body indented 2. The top-level
// help has only Usage, Commands, Switches and Examples, then the line that
// points to the commands' help. The text is the same with and without color.

const MAX_WIDTH = 100;
const DEFAULT_WIDTH = 80;
// a label wider than this puts its description on the next line
const MAX_LABEL = 28;

export interface HelpOptions {
    width: number;
    color: boolean;
}

/** The width help wraps to: FZF_PREVIEW_COLUMNS, then COLUMNS, then the terminal, at most 100; 80 when none is known. */
export function helpWidth(env: NodeJS.ProcessEnv, columns: number | undefined): number {
    const known = [env.FZF_PREVIEW_COLUMNS, env.COLUMNS, columns].map(Number).find(value => Number.isInteger(value) && value > 0);
    return known === undefined ? DEFAULT_WIDTH : Math.min(known, MAX_WIDTH);
}

/** Whether help is in color: never with NO_COLOR, always with CLICOLOR_FORCE, else on a terminal. */
export function helpColor(env: NodeJS.ProcessEnv, isTTY: boolean): boolean {
    if (env.NO_COLOR) {
        return false;
    }
    if (env.CLICOLOR_FORCE && env.CLICOLOR_FORCE !== '0') {
        return true;
    }
    return isTTY;
}

interface Paint {
    heading: (text: string) => string;
    accent: (text: string) => string;
    label: (text: string) => string;
    usage: (text: string) => string;
    text: (lines: string[]) => string[];
}

function painter(color: boolean): Paint {
    const sgr = (code: string) => (text: string) => (color && text ? `\x1b[${code}m${text}\x1b[0m` : text);
    const dim = sgr('2');
    const accent = sgr('38;5;74');
    return {
        heading: sgr('1'),
        accent,
        // UPPERCASE placeholders dim, the rest of a label in the accent color
        label: text => text
            .split(/((?<![-\w])[A-Z][A-Z0-9_]*(?![\w]))/)
            .map((part, i) => (i % 2 ? dim(part) : accent(part)))
            .join(''),
        // UPPERCASE placeholders dim, names in the accent color, the brackets,
        // bars, redirections and = between them plain
        usage: text => text
            .split(/((?<![-\w])[A-Z][A-Z0-9_]*(?![\w])|[[\]|<=]|\.\.\.| +)/)
            .map((part, i) => {
                if (i % 2 === 0) {
                    return accent(part);
                }
                return /^[A-Z]/.test(part) ? dim(part) : part;
            })
            .join(''),
        // a trailing parenthesis (allowed values, the default) dim, also where it wraps
        text: (lines) => {
            const joined = lines.join(' ');
            const match = /\([^()]*\)$/.exec(joined);
            if (!match) {
                return lines;
            }
            let offset = 0;
            return lines.map((line) => {
                const from = Math.max(match.index - offset, 0);
                offset += line.length + 1;
                return from >= line.length ? line : `${line.slice(0, from)}${dim(line.slice(from))}`;
            });
        }
    };
}

/** Lines of at most width characters; a longer word stays whole on its own line. */
export function wrapText(text: string, width: number): string[] {
    const lines: string[] = [];
    let line = '';
    for (const word of text.split(/\s+/).filter(Boolean)) {
        if (line && line.length + 1 + word.length > width) {
            lines.push(line);
            line = word;
        } else {
            line = line ? `${line} ${word}` : word;
        }
    }
    return [...lines, line];
}

function table(rows: Row[], width: number, paint: Paint): string[] {
    const fitting = rows.filter(([label]) => label.length <= MAX_LABEL);
    const labelWidth = Math.max(0, ...(fitting.length ? fitting : rows).map(([label]) => label.length));
    const column = Math.min(labelWidth, MAX_LABEL) + 4;
    const textWidth = Math.max(width - column, 20);
    const pad = ' '.repeat(column);
    return rows.flatMap(([label, text]) => {
        const lines = paint.text(wrapText(text, textWidth));
        const head = `  ${paint.label(label)}`;
        if (label.length > column - 4) {
            return [head, ...lines.map(line => `${pad}${line}`)];
        }
        return lines.map((line, i) => (i === 0 ? `${head}${' '.repeat(column - 2 - label.length)}${line}` : `${pad}${line}`));
    });
}

function paragraph(text: string, width: number): string[] {
    return wrapText(text, width - 2).map(line => `  ${line}`);
}

function examples(rows: Row[], width: number, paint: Paint): string[] {
    return rows.flatMap(([line, text]) => [`  ${paint.accent(line)}`, ...wrapText(text, width - 6).map(part => `      ${part}`)]);
}

/** The help of the program (MAIN) or one of its commands. */
export function renderHelp(command: Command, { width, color }: HelpOptions): string {
    const paint = painter(color);
    const top = command === MAIN;
    const name = top ? PROGRAM : `${PROGRAM} ${command.name}`;
    const sections: string[][] = [];
    const section = (title: string, lines: string[]) => {
        sections.push([paint.heading(`${title}:`), ...lines]);
    };

    sections.push([`${paint.heading(name)} - ${command.summary}`]);
    section('Usage', command.usage.map(line => `  ${paint.usage(line)}`));
    if (command.description && !top) {
        section('Description', paragraph(command.description, width));
    }
    if (command.commands?.length) {
        section('Commands', table(command.commands, width, paint));
    }
    if (command.args?.length && !top) {
        section('Arguments', table(command.args, width, paint));
    }
    const switchRows = command.switches.map((option): Row => [switchLabel(option), switchText(option)]);
    section('Switches', top ? table(switchRows, width, paint) : [...table(switchRows, width, paint), `  Global switches: ${PROGRAM} --help`]);
    if (command.environment?.length && !top) {
        section('Environment', table(command.environment, width, paint));
    }
    if (command.files?.length && !top) {
        section('Files', table(command.files, width, paint));
    }
    section('Examples', examples(command.examples, width, paint));
    if (command.seeAlso?.length && !top) {
        section('See also', paragraph(command.seeAlso.join(', '), width));
    }
    if (top) {
        sections.push([`Run ${PROGRAM} COMMAND --help for details.`]);
    }
    return sections.map(lines => lines.join('\n')).join('\n\n');
}

/** The page of a topic (ccstatusline help TOPIC): line 1, Usage, Description, Environment, Files, Examples and See also. */
export function renderTopic(topic: Topic, { width, color }: HelpOptions): string {
    const paint = painter(color);
    const sections: string[][] = [
        [`${paint.heading(`${PROGRAM} ${topic.name}`)} - ${topic.summary}`],
        [paint.heading('Usage:'), ...topic.usage.map(line => `  ${paint.usage(line)}`)],
        [paint.heading('Description:'), ...paragraph(topic.description, width)]
    ];
    if (topic.environment?.length) {
        sections.push([paint.heading('Environment:'), ...table(topic.environment, width, paint)]);
    }
    if (topic.files?.length) {
        sections.push([paint.heading('Files:'), ...table(topic.files, width, paint)]);
    }
    sections.push([paint.heading('Examples:'), ...examples(topic.examples, width, paint)]);
    if (topic.seeAlso?.length) {
        sections.push([paint.heading('See also:'), ...paragraph(topic.seeAlso.join(', '), width)]);
    }
    return sections.map(lines => lines.join('\n')).join('\n\n');
}
