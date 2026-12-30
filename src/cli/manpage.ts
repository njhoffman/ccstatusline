import { MANPAGE_PROSE } from './manpage-prose';
import {
    COMMANDS,
    ENVIRONMENT_TOPIC,
    MAIN,
    MAN_DESCRIPTION,
    MAN_SEE_ALSO,
    PROGRAM,
    TOPICS,
    switchText,
    type Command,
    type Row,
    type Switch,
    type Topic
} from './spec';

// ccstatusline(1) from the spec: ccstatusline manpage prints it with the
// version, and docs/ccstatusline.1 is the same without one.

/** Text as roff shows it: backslashes, hyphens that copy as hyphens, no line read as a request. */
function escaped(text: string): string {
    return text
        .replace(/\\/g, '\\e')
        .replace(/-/g, '\\-')
        .split('\n')
        .map(line => (/^[.']/.test(line) ? `\\&${line}` : line))
        .join('\n');
}

const bold = (text: string) => `\\fB${escaped(text)}\\fR`;
const italic = (text: string) => `\\fI${escaped(text)}\\fR`;

function item(label: string, text: string): string[] {
    return ['.TP', label, escaped(text)];
}

function rows(list: Row[] | undefined, label: (text: string) => string): string[] {
    return (list ?? []).flatMap(([name, text]) => item(label(name), text));
}

function switchItem(option: Switch): string {
    const forms: string[] = [];
    if (option.short) {
        forms.push(option.value ? `${bold(`-${option.short}`)} ${italic(option.value)}` : bold(`-${option.short}`));
    }
    if (option.long) {
        const value = option.value && (option.optionalValue ? `[=${italic(option.value)}]` : `=${italic(option.value)}`);
        forms.push(value ? `${bold(`--${option.long}`)}${value}` : bold(`--${option.long}`));
    }
    return forms.join(', ');
}

function lines(text: string[]): string[] {
    return text.flatMap((line, i) => (i ? ['.br', escaped(line)] : [escaped(line)]));
}

/** A topic's page, as ccstatusline help TOPIC prints it; environment's variables and files have sections of their own. */
function topicSection(topic: Topic): string[] {
    if (topic.environment ?? topic.files) {
        return [
            `.SS ${escaped(topic.name)}`,
            escaped(`${topic.summary}.`),
            '.PP',
            ...lines(topic.usage),
            '.PP',
            escaped('The variables and files are under ENVIRONMENT and FILES below.')
        ];
    }
    return [
        `.SS ${escaped(topic.name)}`,
        escaped(`${topic.summary}.`),
        '.PP',
        ...lines(topic.usage),
        '.PP',
        escaped(topic.description),
        ...rows(topic.examples, bold)
    ];
}

function commandSection(command: Command): string[] {
    return [
        `.SS ${escaped(command.name)}`,
        escaped(`${command.summary}.`),
        '.PP',
        ...lines(command.usage),
        ...(command.description ? ['.PP', escaped(command.description)] : []),
        ...rows(command.args, italic),
        ...command.switches.flatMap(option => item(switchItem(option), switchText(option))),
        '.PP',
        'Examples:',
        ...rows(command.examples, bold)
    ];
}

/** The man page; version goes in its footer when given. */
export function renderManpage(version?: string): string {
    const source = version ? `${PROGRAM} ${version}` : PROGRAM;
    return [
        `.TH CCSTATUSLINE 1 "" "${escaped(source)}" "User Commands"`,
        '.nh',
        '.SH NAME',
        `${PROGRAM} \\- ${escaped(MAIN.summary)}`,
        '.SH SYNOPSIS',
        ...lines([...MAIN.usage, `${PROGRAM} COMMAND --help`]),
        '.SH DESCRIPTION',
        escaped(MAN_DESCRIPTION),
        '.SH COMMANDS',
        ...COMMANDS.flatMap(commandSection),
        '.SH OPTIONS',
        ...MAIN.switches.flatMap(option => item(switchItem(option), switchText(option))),
        '.SH TOPICS',
        escaped(`${PROGRAM} help TOPIC prints the page of a view for --test-view, a shell for completion, or environment:`),
        ...TOPICS.flatMap(topicSection),
        MANPAGE_PROSE,
        '.SH ENVIRONMENT',
        ...rows(ENVIRONMENT_TOPIC.environment, bold),
        '.SH FILES',
        ...rows(ENVIRONMENT_TOPIC.files, italic),
        '.SH EXAMPLES',
        ...rows(MAIN.examples, bold),
        '.SH EXIT STATUS',
        escaped('0 on success; 1 when the status JSON is missing or invalid, a switch is missing its value, --test-view fails, or a command is unknown.'),
        '.SH SEE ALSO',
        escaped(MAN_SEE_ALSO.join(', '))
    ].join('\n') + '\n';
}
