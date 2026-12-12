import {
    TEST_PROGRESS_MODES,
    type TestProgressMode
} from '../utils/test-progress';

// The command line in one place (help-format v1): --help (cli/help.ts), the
// man page (cli/manpage.ts), the zsh and bash completions (cli/completion.ts)
// and the README's usage block all come from here, and
// src/cli/__tests__/cli.test.ts fails when a committed copy differs from what
// these render.

/** A two-column row: a label and its text. */
export type Row = [label: string, text: string];

/** What completes a switch's value or an operand. */
export type Completer
    = | { kind: 'words'; words: Row[] }
        | { kind: 'files'; glob: string }
        | { kind: 'tmux-pane' };

export interface Switch {
    long?: string;
    short?: string;
    /** The placeholder of a value: --config=FILE, -t PANE. */
    value?: string;
    /** The values the switch takes, when it takes a fixed set: help lists them, completion offers them. */
    values?: string[];
    description: string;
    complete?: Completer;
    /** The switch makes a run of its own: nothing else goes with it. */
    alone?: boolean;
    /** The switch only means something after this one (-t after --test-view). */
    after?: string;
}

export interface Command {
    name: string;
    /** Line 1, the Commands list and the completion's description: at most 70 characters. */
    summary: string;
    usage: string[];
    description?: string;
    commands?: Row[];
    args?: Row[];
    /** What completes the first operand. */
    operand?: Completer;
    switches: Switch[];
    environment?: Row[];
    files?: Row[];
    examples: Row[];
    seeAlso?: string[];
}

export const PROGRAM = 'ccstatusline';

const MODE_TEXT: Record<TestProgressMode, string> = {
    'off': 'No test pane',
    'right': 'The live view in a pane on the right of this one',
    'bottom': 'The live view in a pane below this one, half its height',
    'left': 'The live view in a pane on the left of this one',
    'top': 'The live view in a pane above this one, half its height',
    'compact-bottom': 'Four rows below this pane: the test, its file, the progress bar',
    'compact-top': 'Four rows above this pane: the test, its file, the progress bar',
    'verbose': 'A pane beside this one, half its width, listing every test',
    'notify': 'No pane: a notification with the count, the test and the result',
    'default': 'Remove the setting here: back to the global one or the default'
};

/** The words --test-view takes, each with what it does. */
export const TEST_VIEW_WORDS: Row[] = [
    ...TEST_PROGRESS_MODES.map((mode): Row => [mode, MODE_TEXT[mode]]),
    ['next', 'Step to the view after this pane\'s current one'],
    ['toggle', 'Close the open test pane, or open it again']
];

const HELP_SWITCH: Switch = {
    long: 'help',
    short: 'h',
    description: 'Print this help and exit',
    alone: true
};

export const GLOBAL_SWITCHES: Switch[] = [
    {
        long: 'config',
        value: 'FILE',
        description: 'Read and save the settings in FILE instead of ~/.config/ccstatusline/settings.json',
        complete: { kind: 'files', glob: '*.json' }
    },
    {
        long: 'hook',
        description: 'Handle the Claude Code hook event on stdin; the hooks the editor installs for some widgets run this'
    },
    {
        long: 'serve',
        description: 'Run the render server ccstatusline-client draws through; the client starts it, and it exits after ten idle minutes',
        alone: true
    },
    {
        long: 'test-view',
        value: 'VIEW',
        values: TEST_VIEW_WORDS.map(([word]) => word),
        description: 'Show the test-progress view of this tmux pane, or set it to VIEW; without a VIEW it prints the current one and where it is set',
        complete: { kind: 'words', words: TEST_VIEW_WORDS },
        alone: true
    },
    {
        long: 'global',
        description: 'With --test-view VIEW: set the default of every pane instead of this pane\'s',
        after: 'test-view'
    },
    {
        short: 't',
        value: 'PANE',
        description: 'With --test-view: the tmux pane to show or set, as %N (default: $TMUX_PANE)',
        complete: { kind: 'tmux-pane' },
        after: 'test-view'
    },
    {
        long: 'version',
        description: 'Print the version and exit',
        alone: true
    },
    HELP_SWITCH
];

const COMPLETION: Command = {
    name: 'completion',
    summary: 'Print the zsh or bash completion script',
    usage: [`${PROGRAM} completion zsh | bash`],
    description: 'just install puts both where the shells load them: _ccstatusline in ~/.local/share/zsh/site-functions and ccstatusline in ~/.local/share/bash-completion/completions.',
    args: [
        ['zsh', 'The zsh completion, a _ccstatusline function for a directory on $fpath'],
        ['bash', 'The bash completion, for bash-completion or to source']
    ],
    operand: {
        kind: 'words',
        words: [
            ['zsh', 'The zsh completion'],
            ['bash', 'The bash completion']
        ]
    },
    switches: [],
    examples: [
        [`${PROGRAM} completion zsh > ~/.local/share/zsh/site-functions/_ccstatusline`, 'Install the zsh completion for new shells'],
        [`source <(${PROGRAM} completion bash)`, 'Complete ccstatusline in this bash']
    ],
    seeAlso: [`${PROGRAM} manpage`]
};

const MANPAGE: Command = {
    name: 'manpage',
    summary: 'Print the man page, ccstatusline(1), in roff',
    usage: [`${PROGRAM} manpage`],
    description: 'just install puts it in ~/.local/share/man/man1/ccstatusline.1.',
    switches: [],
    examples: [
        [`${PROGRAM} manpage | man -l -`, 'Read the man page without installing it'],
        [`${PROGRAM} manpage > ~/.local/share/man/man1/ccstatusline.1`, 'Install it for man ccstatusline']
    ],
    seeAlso: [`${PROGRAM} completion`]
};

const HELP: Command = {
    name: 'help',
    summary: 'Print the help of ccstatusline or of one of its commands',
    usage: [`${PROGRAM} help [COMMAND]`],
    description: `${PROGRAM} help COMMAND, ${PROGRAM} COMMAND --help and ${PROGRAM} COMMAND -h print the same.`,
    args: [['COMMAND', 'completion, help or manpage (default: the help of ccstatusline)']],
    operand: { kind: 'words', words: [] },
    switches: [],
    examples: [
        [`${PROGRAM} help completion`, 'The help of the completion command'],
        [`${PROGRAM} help`, 'The same as ccstatusline --help']
    ]
};

/** The commands, in the order help lists them. */
export const COMMANDS: Command[] = [COMPLETION, HELP, MANPAGE];

HELP.operand = { kind: 'words', words: COMMANDS.map((command): Row => [command.name, command.summary]) };

export const MAIN: Command = {
    name: PROGRAM,
    summary: 'A customizable status line for Claude Code',
    usage: [
        `${PROGRAM} [--config=FILE]`,
        `${PROGRAM} [--config=FILE] < STATUS_JSON`,
        `${PROGRAM} [--config=FILE] --hook < HOOK_JSON`,
        `${PROGRAM} --serve`,
        `${PROGRAM} --test-view [VIEW] [--global] [-t PANE]`,
        `${PROGRAM} COMMAND [ARGUMENTS]`
    ],
    description: 'Claude Code runs ccstatusline with the session\'s status JSON on stdin, and it prints the status lines: the model, git state, token and context use, plan usage, costs, timers and other widgets. Run on a terminal with nothing on stdin, it opens an editor for the lines, their widgets, colors and the other settings, which can also install it as Claude Code\'s status line command.',
    commands: COMMANDS.map((command): Row => [command.name, command.summary]),
    args: [
        ['VIEW', 'A view for --test-view, one of these:'],
        ...TEST_VIEW_WORDS
    ],
    switches: GLOBAL_SWITCHES,
    environment: [
        ['CCSTATUSLINE_WIDTH', 'The terminal width to lay lines out for, before COLUMNS and probing the terminal; lines use the width minus 5 columns'],
        ['CCSTATUSLINE_CONTEXT_WINDOW_SIZE', 'The context window size in tokens, over the size Claude Code reports'],
        ['CCSTATUSLINE_CONTEXT_SIZE_FALLBACK', 'The context window size when none is known (default: 200000)'],
        ['CCSTATUSLINE_STDIN_TIMEOUT_MS', 'How long to wait for the status JSON on stdin, in milliseconds (default: 5000)'],
        ['CCSTATUSLINE_PROFILE', 'A file each render appends its timings to as a JSON line: the start, each phase and each widget; bun run bench reads them'],
        ['CCSTATUSLINE_SOCKET', 'The render server\'s socket, in a directory only you can enter (default: ~/.cache/ccstatusline/render/server.sock)'],
        ['CCSTATUSLINE_CLIENT_TIMEOUT', 'Seconds ccstatusline-client waits for a busy render server before drawing on its own (default: 2)'],
        ['CCSTATUSLINE_NODE', 'The node ccstatusline-client runs ccstatusline with (default: node)'],
        ['CCSTATUSLINE_DEV_RELOAD', 'Set to 1, the editor runs under a supervisor that restarts it when ctrl+r asks'],
        ['CLAUDE_CONFIG_DIR', 'Claude Code\'s configuration directory, whose settings.json holds the status line command (default: ~/.claude)'],
        ['NO_COLOR', 'Help without colors'],
        ['CLICOLOR_FORCE', 'Help in colors also when stdout is no terminal']
    ],
    files: [
        ['~/.config/ccstatusline/settings.json', 'The settings, unless --config names another file'],
        ['~/.cache/ccstatusline/', 'Caches: git answers, transcript scans, usage data, widths and tmux answers; removing it loses nothing but time']
    ],
    examples: [
        [PROGRAM, 'Open the editor for the status lines'],
        [`${PROGRAM} --test-view toggle`, 'Close the test pane of this tmux pane, or open it again'],
        [`${PROGRAM} --test-view compact-bottom --global`, 'Four rows below the pane for every pane without a view of its own'],
        [`${PROGRAM} --test-view`, 'The view of this pane, and whether it is set here or inherited'],
        [`${PROGRAM} completion zsh > ~/.local/share/zsh/site-functions/_ccstatusline`, 'Install the zsh completion']
    ],
    seeAlso: ['claude(1)', 'tmux(1)', 'docs/USAGE.md']
};

/** The command a name asks for, the program itself for its own name. */
export function findCommand(name: string): Command | undefined {
    return name === PROGRAM ? MAIN : COMMANDS.find(command => command.name === name);
}

/** A switch as help writes it: the short form first, a value as --name=VALUE or -s VALUE. */
export function switchLabel(option: Switch): string {
    const forms: string[] = [];
    if (option.short) {
        forms.push(option.value && !option.long ? `-${option.short} ${option.value}` : `-${option.short}`);
    }
    if (option.long) {
        forms.push(option.value ? `--${option.long}=${option.value}` : `--${option.long}`);
    }
    return forms.join(', ');
}

/** A switch's description as help writes it: its allowed values last, in parentheses. */
export function switchText(option: Switch): string {
    return option.values ? `${option.description} (${option.values.join(', ')})` : option.description;
}
