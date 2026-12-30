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
    = | { kind: 'words'; words: Row[]; /** The zsh tag, singular: view for views. */ tag?: string }
        | { kind: 'groups'; groups: { tag: string; label: string; words: Row[] }[] }
        | { kind: 'files'; glob: string }
        | { kind: 'tmux-pane' };

export interface Switch {
    long?: string;
    short?: string;
    /** The placeholder of a value: --config=FILE, -t PANE. */
    value?: string;
    /** The value may be left out: --test-view[=VIEW]. */
    optionalValue?: boolean;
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
    /** What completes the operand after a first operand of after: help widget TYPE. */
    follower?: Follower;
}

/**
 * The operand after a given first operand: the widget types after help
 * widget, which only the completions load (widget-pages.ts).
 */
export interface Follower {
    after: string;
    tag: string;
    label: string;
}

export const PROGRAM = 'ccstatusline';

/**
 * A page of its own for a literal value the completions offer (a view, a
 * shell): ccstatusline help TOPIC prints it, and its summary is the value's
 * description in the help and the completions.
 */
export interface Topic {
    name: string;
    /** Line 1 and the value's description wherever it is listed: at most 70 characters. */
    summary: string;
    usage: string[];
    description: string;
    /** More of the Description: paragraphs, and tables under a line of their own. */
    notes?: TopicNote[];
    args?: Row[];
    /** Arguments in groups, each under its title: help widgets lists the widget types by category. */
    argGroups?: { title: string; rows: Row[] }[];
    environment?: Row[];
    files?: Row[];
    examples: Row[];
    seeAlso?: string[];
}

// Where a view is kept and how it is set, the end of every view's page
const VIEW_SETTING = 'ccstatusline keeps the view in the @test_progress_pane tmux option, of the pane or, with --global, of every pane without one of its own; when test-progress is installed it sets it through test-progress layout, which also lays an open test pane out again at once. TEST_PROGRESS_PANE in a shell\'s environment overrides the option there.';

function viewTopic(name: TestProgressMode | 'next' | 'toggle', summary: string, description: string, examples: Row[]): Topic {
    const withGlobal = name !== 'toggle';
    return {
        name,
        summary,
        usage: [`${PROGRAM} --test-view ${name}${withGlobal ? ' [--global]' : ''} [-t PANE]`],
        description: name === 'toggle' ? description : `${description} ${VIEW_SETTING}`,
        examples,
        seeAlso: [`${PROGRAM} --help (--test-view)`, 'test-progress layout --help']
    };
}

const VIEW_TOPICS: Record<TestProgressMode | 'next' | 'toggle', Topic> = {
    'off': viewTopic('off', 'No test pane', 'Test runs started from the pane open no test pane and send no notification; test-progress still keeps every run, for test-progress watch and show.', [
        [`${PROGRAM} --test-view off`, 'No test pane for runs started from this pane'],
        [`${PROGRAM} --test-view off --global`, 'No test pane in any pane without a view of its own']
    ]),
    'right': viewTopic('right', 'The live view in a pane on the right of this one', 'A test run opens the live view, the test running, the counts and the failures as they come, in a pane on the right of the pane that started it. This is test-progress\'s default view.', [
        [`${PROGRAM} --test-view right`, 'The live view on the right of this pane'],
        [`${PROGRAM} --test-view right --global`, 'The live view on the right for every pane without a view of its own']
    ]),
    'bottom': viewTopic('bottom', 'The live view in a pane below this one, half its height', 'A test run opens the live view in a pane below the pane that started it, half that pane\'s height.', [
        [`${PROGRAM} --test-view bottom`, 'The live view below this pane'],
        [`${PROGRAM} --test-view bottom --global`, 'The live view below every pane without a view of its own']
    ]),
    'left': viewTopic('left', 'The live view in a pane on the left of this one', 'A test run opens the live view in a pane on the left of the pane that started it.', [
        [`${PROGRAM} --test-view left`, 'The live view on the left of this pane'],
        [`${PROGRAM} --test-view left --global`, 'The live view on the left for every pane without a view of its own']
    ]),
    'top': viewTopic('top', 'The live view in a pane above this one, half its height', 'A test run opens the live view in a pane above the pane that started it, half that pane\'s height.', [
        [`${PROGRAM} --test-view top`, 'The live view above this pane'],
        [`${PROGRAM} --test-view top --global`, 'The live view above every pane without a view of its own']
    ]),
    'compact-bottom': viewTopic('compact-bottom', 'Four rows below this pane: the test, its file, the progress bar', 'A test run opens a pane of four rows below the pane that started it: the test running, its file and a progress bar.', [
        [`${PROGRAM} --test-view compact-bottom`, 'Four rows below this pane'],
        [`${PROGRAM} --test-view compact-bottom --global`, 'Four rows below every pane without a view of its own']
    ]),
    'compact-top': viewTopic('compact-top', 'Four rows above this pane: the test, its file, the progress bar', 'A test run opens a pane of four rows above the pane that started it: the test running, its file and a progress bar.', [
        [`${PROGRAM} --test-view compact-top`, 'Four rows above this pane'],
        [`${PROGRAM} --test-view compact-top --global`, 'Four rows above every pane without a view of its own']
    ]),
    'verbose': viewTopic('verbose', 'A pane beside this one, half its width, listing every test', 'A test run opens a pane beside the pane that started it, half its width, that lists every test as it finishes rather than only the failures.', [
        [`${PROGRAM} --test-view verbose`, 'Every test listed beside this pane'],
        [`${PROGRAM} --test-view verbose --global`, 'Every test listed beside every pane without a view of its own']
    ]),
    'notify': viewTopic('notify', 'No pane: a notification with the count, the test and the result', 'A test run opens no pane: a notifyd notification follows it instead, with the count, the test running and, at the end, the result.', [
        [`${PROGRAM} --test-view notify`, 'A notification for runs from this pane'],
        [`${PROGRAM} --test-view notify --global`, 'A notification for runs from every pane without a view of its own']
    ]),
    'default': viewTopic('default', 'Remove the setting here: back to the global one or the default', 'Removes the view set on the pane, which then follows the global view; with --global, removes the global view, so panes without a view of their own go back to test-progress\'s default, right.', [
        [`${PROGRAM} --test-view default`, 'This pane follows the global view again'],
        [`${PROGRAM} --test-view default --global`, 'Panes without a view of their own go back to right']
    ]),
    'next': viewTopic('next', 'Step to the view after this pane\'s current one', 'Sets the view after the one the pane uses now, in the order right, bottom, left, top, compact-bottom, compact-top, notify, off and round again, as test-progress layout next does; meant for a tmux key.', [
        [`${PROGRAM} --test-view next`, 'The next view for this pane'],
        [`${PROGRAM} --test-view next --global`, 'The next view for every pane without a view of its own']
    ]),
    'toggle': viewTopic('toggle', 'Close the open test pane, or open it again', 'Closes the test pane of the pane, keeping its layout, or opens it again in that layout with the latest run of the pane\'s project; meant for a tmux key. It needs test-progress, and takes no --global.', [
        [`${PROGRAM} --test-view toggle`, 'Close the test pane of this pane, or open it again'],
        [`${PROGRAM} --test-view toggle -t "$TMUX_PANE"`, 'The same, naming the pane as a tmux key would']
    ])
};

const SHELL_TOPICS: Topic[] = [
    {
        name: 'zsh',
        summary: 'The zsh completion, a _ccstatusline function for a directory on $fpath',
        usage: [`${PROGRAM} completion zsh`],
        description: 'Prints the zsh completion: it describes each command, switch, view and topic, with commands, switches, views and topics in groups of their own. just install puts it in ~/.local/share/zsh/site-functions/_ccstatusline.',
        examples: [
            [`${PROGRAM} completion zsh > ~/.local/share/zsh/site-functions/_ccstatusline`, 'Install the zsh completion for new shells'],
            [`${PROGRAM} completion zsh | head -20`, 'The start of the script']
        ],
        seeAlso: [`${PROGRAM} completion`, `${PROGRAM} bash`]
    },
    {
        name: 'bash',
        summary: 'The bash completion, for bash-completion or to source',
        usage: [`${PROGRAM} completion bash`],
        description: 'Prints the bash completion: commands, switches, views and topics, without descriptions. just install puts it in ~/.local/share/bash-completion/completions/ccstatusline, where bash-completion loads it on first use.',
        examples: [
            [`${PROGRAM} completion bash > ~/.local/share/bash-completion/completions/ccstatusline`, 'Install the bash completion for new shells'],
            [`${PROGRAM} completion bash | bash -n`, 'Check that the script parses']
        ],
        seeAlso: [`${PROGRAM} completion`, `${PROGRAM} zsh`]
    }
];

/** A paragraph, or a table under a line of its own, in a topic's Description. */
export type TopicNote = string | { title: string; rows: Row[] };

/**
 * help widgets: the list of widget types is added when the page is printed
 * (widget-pages.ts), since it loads every widget.
 */
export const WIDGETS_TOPIC: Topic = {
    name: 'widgets',
    summary: 'Every widget type, by category, with what it shows',
    usage: [`${PROGRAM} help widgets`, `${PROGRAM} help widget TYPE`],
    description: 'A status line is made of widgets, each an item of a line in settings.json with its type. The editor adds them from its widget picker, which groups them by the same categories. Each type has a page of its own, with what it shows, its category and the metadata keys of its item.',
    examples: [
        [`${PROGRAM} help widgets`, 'Every widget type, by category'],
        [`${PROGRAM} help widget git-branch`, 'The page of the Git Branch widget']
    ],
    seeAlso: [`${PROGRAM} help widget`]
};

/** help widget, without a type: how to ask for a widget's page. */
export const WIDGET_TOPIC: Topic = {
    name: 'widget',
    summary: 'The page of a widget type: ccstatusline help widget TYPE',
    usage: [`${PROGRAM} help widget TYPE`],
    description: 'Prints the page of a widget type: what it shows, its category in the editor\'s widget picker, when it can hide and the metadata keys its item takes in settings.json. An unknown type is an error.',
    args: [['TYPE', `A widget type, as in settings.json (${PROGRAM} help widgets lists them)`]],
    examples: [
        [`${PROGRAM} help widget context-percentage`, 'What the Context % widget shows, and its settings'],
        [`${PROGRAM} help widgets`, 'Every widget type, by category']
    ],
    seeAlso: [`${PROGRAM} help widgets`]
};

/** The variables and files ccstatusline reads: help environment, and the man page's ENVIRONMENT and FILES. */
export const ENVIRONMENT_TOPIC: Topic = {
    name: 'environment',
    summary: 'The environment variables and files ccstatusline reads',
    usage: [`${PROGRAM} help environment`],
    description: 'Variables in ccstatusline\'s environment, such as those set in the statusLine command of Claude Code\'s settings.json, change how it lays the lines out, where it keeps its state and how help looks. The man page lists the same under ENVIRONMENT and FILES.',
    environment: [
        ['CCSTATUSLINE_WIDTH', 'The terminal width to lay lines out for, before COLUMNS and probing the terminal; lines use the width minus 5 columns'],
        ['CCSTATUSLINE_MAX_WIDTH', 'The widest a line gets, in columns, over the maxLineWidth setting: flex separators fill only up to it; 0 is no limit, whatever the setting'],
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
        [`${PROGRAM} --config="$HOME/.config/ccstatusline/work.json"`, 'Open the editor on another settings file than settings.json'],
        [`${PROGRAM} manpage | man -l -`, 'The same variables and files in the man page']
    ]
};

/** The topics ccstatusline help TOPIC prints, in the order help lists them: the views, the shells, the environment, then the widget pages. */
export const TOPICS: Topic[] = [
    ...TEST_PROGRESS_MODES.map(mode => VIEW_TOPICS[mode]),
    VIEW_TOPICS.next,
    VIEW_TOPICS.toggle,
    ...SHELL_TOPICS,
    ENVIRONMENT_TOPIC,
    WIDGETS_TOPIC,
    WIDGET_TOPIC
];

const row = (topic: Topic): Row => [topic.name, topic.summary];

/** The words --test-view takes, each with what it does. */
export const TEST_VIEW_WORDS: Row[] = [...TEST_PROGRESS_MODES, 'next', 'toggle'].map(name => row(VIEW_TOPICS[name as keyof typeof VIEW_TOPICS]));

/** The shells completion takes, each with what it prints. */
export const SHELL_WORDS: Row[] = SHELL_TOPICS.map(row);

/** The topic a name asks for. */
export function findTopic(name: string): Topic | undefined {
    return TOPICS.find(topic => topic.name === name);
}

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
        long: 'serve-status',
        description: 'Print the running render server\'s statistics: renders, render times, abandoned requests, client timeouts, the queue and the slowest widgets; exits 1 when no server runs'
    },
    {
        long: 'json',
        description: 'With --serve-status: print the statistics as JSON'
    },
    {
        long: 'test-view',
        value: 'VIEW',
        optionalValue: true,
        values: TEST_VIEW_WORDS.map(([word]) => word),
        description: `Set the test-progress view of this tmux pane to VIEW, or print the view and where it is set; ${PROGRAM} help VIEW describes each`,
        complete: { kind: 'words', words: TEST_VIEW_WORDS, tag: 'view' },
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
    args: SHELL_WORDS,
    operand: { kind: 'words', words: SHELL_WORDS, tag: 'shell' },
    switches: [],
    examples: [
        [`${PROGRAM} completion zsh > ~/.local/share/zsh/site-functions/_ccstatusline`, 'Install the zsh completion for new shells'],
        [`${PROGRAM} completion bash > ~/.local/share/bash-completion/completions/ccstatusline`, 'Install the bash completion for new shells']
    ],
    seeAlso: [`${PROGRAM} manpage`, `${PROGRAM} help zsh`, `${PROGRAM} help bash`]
};

const DOCTOR: Command = {
    name: 'doctor',
    summary: 'Check the install, the render server and the settings for problems',
    usage: [`${PROGRAM} doctor [--prune]`],
    description: `Checks, a line each, that ~/.local/bin links to this checkout's build and the build is current (as just install-check does), the render server's client, socat and socket, Claude Code's statusLine command and refreshInterval, and the settings file the status line reads, naming every invalid value by its path. Each line starts with ok, info, warn or fail, and the exit status is 1 when any fails. Then it lists the caches in ~/.cache/ccstatusline, each folder with its files and size. It changes nothing but, with --prune, the caches.`,
    switches: [
        {
            long: 'prune',
            description: 'First delete what the daily cache prune would: files unused for two weeks, temp files left by interrupted writes and files no release reads'
        }
    ],
    examples: [
        [`${PROGRAM} doctor`, 'Check the install and the settings, and list the caches'],
        [`${PROGRAM} doctor --prune`, 'The same, after pruning the caches'],
        [`${PROGRAM} doctor | grep -v '^ok'`, 'Only the lines that need a look']
    ],
    seeAlso: [`${PROGRAM} help environment`]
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
    summary: 'Print the help of ccstatusline, of a command or of a topic',
    usage: [`${PROGRAM} help [COMMAND | TOPIC]`, `${PROGRAM} help widget TYPE`],
    description: `${PROGRAM} help COMMAND, ${PROGRAM} COMMAND --help and ${PROGRAM} COMMAND -h print the same. A topic is a value the completions offer, a view for --test-view or a shell for completion, environment, the variables and files ccstatusline reads, or widgets, the list of widget types; each has a page of its own, and so does each widget type.`,
    args: [
        ['COMMAND', 'completion, doctor, help or manpage (default: the help of ccstatusline)'],
        ['TOPIC', `A view, a shell, environment or widgets: ${TOPICS.map(topic => topic.name).join(', ')}`],
        ['widget TYPE', `The page of a widget type (${PROGRAM} help widgets lists them)`]
    ],
    operand: { kind: 'words', words: [] },
    switches: [],
    examples: [
        [`${PROGRAM} help completion`, 'The help of the completion command'],
        [`${PROGRAM} help compact-bottom`, 'What the compact-bottom test view shows, and how to set it'],
        [`${PROGRAM} help widget git-branch`, 'What the Git Branch widget shows, and its settings'],
        [`${PROGRAM} help`, 'The same as ccstatusline --help']
    ],
    follower: { after: 'widget', tag: 'widgets', label: 'widget type' }
};

/** The commands, in the order help lists them. */
export const COMMANDS: Command[] = [COMPLETION, DOCTOR, HELP, MANPAGE];

HELP.operand = {
    kind: 'groups',
    groups: [
        { tag: 'commands', label: 'command', words: COMMANDS.map((command): Row => [command.name, command.summary]) },
        { tag: 'topics', label: 'topic', words: TOPICS.map(row) }
    ]
};

export const MAIN: Command = {
    name: PROGRAM,
    summary: 'A customizable status line for Claude Code',
    usage: [
        `${PROGRAM} [--config=FILE]`,
        `${PROGRAM} [--config=FILE] < STATUS_JSON`,
        `${PROGRAM} [--config=FILE] --hook < HOOK_JSON`,
        `${PROGRAM} --serve`,
        `${PROGRAM} --serve-status [--json]`,
        `${PROGRAM} --test-view[=VIEW] [--global] [-t PANE]`,
        `${PROGRAM} COMMAND [ARGUMENTS]`
    ],
    commands: COMMANDS.map((command): Row => [command.name, command.summary]),
    switches: GLOBAL_SWITCHES,
    examples: [
        [PROGRAM, 'Open the editor for the status lines'],
        [`${PROGRAM} --test-view toggle`, 'Close the test pane of this tmux pane, or open it again'],
        [`${PROGRAM} --test-view compact-bottom --global`, 'Four rows below the pane for every pane without a view of its own'],
        [`${PROGRAM} --test-view`, 'The view of this pane, and whether it is set here or inherited'],
        [`${PROGRAM} completion zsh > ~/.local/share/zsh/site-functions/_ccstatusline`, 'Install the zsh completion']
    ]
};

/**
 * The sections of the program's help that top-level --help leaves out (help-format v1
 * allows it only Usage, Commands, Switches and Examples): ccstatusline(1) has them.
 */
export const MAN_DESCRIPTION = 'Claude Code runs ccstatusline with the session\'s status JSON on stdin, and it prints the status lines: the model, git state, token and context use, plan usage, costs, timers and other widgets. Run on a terminal with nothing on stdin, it opens an editor for the lines, their widgets, colors and the other settings, which can also install it as Claude Code\'s status line command.';
export const MAN_SEE_ALSO = ['tmux(1)', `${PROGRAM} help environment`, 'https://github.com/njhoffman/ccstatusline/blob/main/docs/USAGE.md'];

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
        const value = option.optionalValue ? `[=${option.value}]` : `=${option.value}`;
        forms.push(option.value ? `--${option.long}${value}` : `--${option.long}`);
    }
    return forms.join(', ');
}

/** A switch's description as help writes it: its allowed values last, in parentheses. */
export function switchText(option: Switch): string {
    return option.values ? `${option.description} (${option.values.join(', ')})` : option.description;
}
