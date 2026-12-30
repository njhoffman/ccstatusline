import { renderCompletion } from './completion';
import {
    helpColor,
    helpWidth,
    renderHelp,
    renderTopic
} from './help';
import {
    COMMANDS,
    MAIN,
    PROGRAM,
    findCommand,
    findTopic
} from './spec';
import { findUnknownSwitch } from './wants';

// The commands (help, completion, manpage), --help and help TOPIC. src/bin.ts and
// src/ccstatusline.ts send the arguments here when wantsCli (cli/wants.ts)
// says so, before anything of the status line loads.

export interface CliIo {
    out: (text: string) => void;
    err: (text: string) => void;
    env: NodeJS.ProcessEnv;
    isTTY: boolean;
    columns: number | undefined;
    version: () => Promise<string>;
}

const HELP_FLAGS = ['--help', '-h'];

function unknown(name: string, io: CliIo): number {
    io.err(`${PROGRAM}: unknown command '${name}' (${PROGRAM} --help lists them)`);
    return 1;
}

// Exit status 2, as for any misuse of the command line
function unknownSwitch(name: string, io: CliIo): number {
    io.err(`${PROGRAM}: unknown switch: ${name}`);
    io.err(`Run ${PROGRAM} --help for usage.`);
    return 2;
}

function unknownTopic(name: string, io: CliIo): number {
    io.err(`${PROGRAM}: unknown command or topic '${name}' (${PROGRAM} help --help lists them)`);
    return 1;
}

/** Runs the command args ask for and returns its exit status. */
export async function runCli(args: string[], io: CliIo): Promise<number> {
    const options = { width: helpWidth(io.env, io.columns), color: helpColor(io.env, io.isTTY) };
    const [first, second] = args;
    const isWord = (arg: string | undefined) => arg !== undefined && !arg.startsWith('-');

    if (first === 'help' || args.some(arg => HELP_FLAGS.includes(arg))) {
        // help [COMMAND], COMMAND --help, --help
        const helpOfHelp = first === 'help' && second !== undefined && HELP_FLAGS.includes(second);
        const name = first === 'help' && !helpOfHelp ? (isWord(second) ? second : undefined) : (isWord(first) ? first : undefined);
        const command = name === undefined ? MAIN : findCommand(name);
        if (!command || (command === MAIN && name !== undefined)) {
            // help TOPIC: a value the completions offer
            const topic = first === 'help' && name !== undefined ? findTopic(name) : undefined;
            if (topic) {
                io.out(renderTopic(topic, options));
                return 0;
            }
            return first === 'help' ? unknownTopic(name ?? '', io) : unknown(name ?? '', io);
        }
        io.out(renderHelp(command, options));
        return 0;
    }

    // A status line run (switches first) with a switch nothing reads: refused
    // in every mode, so a typo neither renders nor opens the editor
    const badSwitch = first?.startsWith('-') ? findUnknownSwitch(args) : undefined;
    if (badSwitch !== undefined) {
        return unknownSwitch(badSwitch, io);
    }

    if (first === 'completion') {
        const script = args.length === 2 && second !== undefined ? renderCompletion(second) : null;
        if (script === null) {
            io.err(`Usage: ${PROGRAM} completion zsh | bash`);
            return 1;
        }
        io.out(script.replace(/\n$/, ''));
        return 0;
    }

    if (first === 'manpage') {
        if (args.length > 1) {
            io.err(`Usage: ${PROGRAM} manpage`);
            return 1;
        }
        const { renderManpage } = await import('./manpage');
        io.out(renderManpage(await io.version()).replace(/\n$/, ''));
        return 0;
    }

    if (first !== undefined && COMMANDS.every(command => command.name !== first)) {
        return unknown(first, io);
    }
    return 0;
}

/** runCli on this process: its arguments, stdout and stderr. */
export async function runCliProcess(args: string[]): Promise<number> {
    return runCli(args, {
        out: text => process.stdout.write(`${text}\n`),
        err: text => process.stderr.write(`${text}\n`),
        env: process.env,
        isTTY: process.stdout.isTTY,
        columns: process.stdout.columns,
        version: async () => (await import('../utils/terminal')).getPackageVersion()
    });
}
