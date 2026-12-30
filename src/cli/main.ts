import {
    helpColor,
    helpWidth,
    renderHelp,
    renderTopic,
    type HelpOptions
} from './help';
import {
    COMMANDS,
    MAIN,
    PROGRAM,
    findCommand,
    findTopic
} from './spec';
import { findUnknownSwitch } from './wants';

// The commands (completion, doctor, help, manpage), --help and help TOPIC. src/bin.ts and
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

function unknownWidget(name: string, io: CliIo): number {
    io.err(`${PROGRAM}: unknown widget type '${name}' (${PROGRAM} help widgets lists them)`);
    return 1;
}

/** help widgets and help widget TYPE, which load every widget, so only when asked for. */
async function printWidgetPage(type: string | undefined, io: CliIo, options: HelpOptions): Promise<number> {
    const { widgetTopic, widgetsTopic } = await import('./widget-pages');
    if (type === undefined) {
        io.out(renderTopic(widgetsTopic(), options));
        return 0;
    }
    const topic = widgetTopic(type);
    if (!topic) {
        return unknownWidget(type, io);
    }
    io.out(renderTopic(topic, options));
    return 0;
}

function unknownTopic(name: string, io: CliIo): number {
    io.err(`${PROGRAM}: unknown command or topic '${name}' (${PROGRAM} help --help lists them)`);
    return 1;
}

/** Runs the command args ask for and returns its exit status. */
export async function runCli(args: string[], io: CliIo): Promise<number> {
    const options = { width: helpWidth(io.env, io.columns), color: helpColor(io.env, io.isTTY) };
    const [first, second, third] = args;
    const isWord = (arg: string | undefined) => arg !== undefined && !arg.startsWith('-');

    // help widgets, help widget TYPE
    if (first === 'help' && second === 'widgets') {
        return printWidgetPage(undefined, io, options);
    }
    if (first === 'help' && second === 'widget' && isWord(third)) {
        return printWidgetPage(third, io, options);
    }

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

    if (first === 'doctor') {
        return doctorCommand(args.slice(1), io);
    }

    if (first === 'completion') {
        // Loaded here: the completions carry every widget type
        const { renderCompletion } = await import('./completion');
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

async function doctorCommand(args: string[], io: CliIo): Promise<number> {
    const badSwitch = args.find(arg => arg.startsWith('-') && arg !== '--prune');
    if (badSwitch !== undefined) {
        io.err(`${PROGRAM}: unknown switch: ${badSwitch}`);
        io.err(`Run ${PROGRAM} doctor --help for usage.`);
        return 2;
    }
    if (args.some(arg => !arg.startsWith('-'))) {
        io.err(`Usage: ${PROGRAM} doctor [--prune]`);
        return 1;
    }
    const { runDoctor } = await import('./doctor');
    return runDoctor({ prune: args.includes('--prune') }, io);
}

/**
 * A writer to a stream that goes quiet once its reader has gone (EPIPE, as
 * in ccstatusline --help | head -1): the command finishes without a stack
 * trace, and nothing more is written.
 */
export function quietOnClosedPipe(stream: NodeJS.WritableStream): (text: string) => void {
    let closed = false;
    stream.on('error', (error: NodeJS.ErrnoException) => {
        if (error.code === 'EPIPE' || error.code === 'ERR_STREAM_DESTROYED') {
            closed = true;
            return;
        }
        throw error;
    });
    return (text) => {
        if (!closed) {
            stream.write(`${text}\n`);
        }
    };
}

/** runCli on this process: its arguments, stdout and stderr. */
export async function runCliProcess(args: string[]): Promise<number> {
    return runCli(args, {
        out: quietOnClosedPipe(process.stdout),
        err: quietOnClosedPipe(process.stderr),
        env: process.env,
        isTTY: process.stdout.isTTY,
        columns: process.stdout.columns,
        version: async () => (await import('../utils/terminal')).getPackageVersion()
    });
}
