import { TEST_PROGRESS_MODES } from './test-progress';

// The command line, for --help. docs/ccstatusline.1 and the completions in
// completions/ cover the same options and variables; a test keeps them in step.

export interface CliOption {
    flags: string[];
    argument?: string;
    description: string;
}

export const CLI_OPTIONS: CliOption[] = [
    {
        flags: ['--config'],
        argument: 'FILE',
        description: 'Read and save settings in FILE instead of ~/.config/ccstatusline/settings.json.'
    },
    {
        flags: ['--hook'],
        description: 'Handle a Claude Code hook event from stdin (the hooks the TUI installs run this).'
    },
    {
        flags: ['--serve'],
        description: 'Run the render server that ccstatusline-client draws through (the client starts it; it exits after ten idle minutes).'
    },
    {
        flags: ['--test-view'],
        argument: '[MODE|next|toggle] [--global] [-t PANE]',
        description: `Show or set the test-progress view for this tmux pane; with --global, the default for every pane. MODE is one of ${TEST_PROGRESS_MODES.join(', ')}; next steps to the following one; toggle closes the open test pane, or opens it again. -t names another tmux pane.`
    },
    {
        flags: ['--version'],
        description: 'Print the version and exit.'
    },
    {
        flags: ['--help', '-h'],
        description: 'Print this help and exit.'
    }
];

export interface CliVariable {
    name: string;
    description: string;
}

export const CLI_ENVIRONMENT: CliVariable[] = [
    { name: 'CCSTATUSLINE_WIDTH', description: 'Terminal width to lay lines out for, before COLUMNS and probing.' },
    { name: 'CCSTATUSLINE_CONTEXT_WINDOW_SIZE', description: 'Context window size in tokens, over the size Claude Code reports.' },
    { name: 'CCSTATUSLINE_CONTEXT_SIZE_FALLBACK', description: 'Context window size used when none is known (default 200000).' },
    { name: 'CCSTATUSLINE_STDIN_TIMEOUT_MS', description: 'How long to wait for the status JSON on stdin (default 5000).' },
    { name: 'CCSTATUSLINE_PROFILE', description: 'A file each render appends its timings to, one JSON line: startup, phases, each widget (bun run bench reads them).' },
    { name: 'CCSTATUSLINE_SOCKET', description: 'The render server\'s socket (default ~/.cache/ccstatusline/render/server.sock).' },
    { name: 'CCSTATUSLINE_CLIENT_TIMEOUT', description: 'Seconds ccstatusline-client waits for a busy render server before drawing on its own (default 2).' },
    { name: 'CLAUDE_CONFIG_DIR', description: 'Claude Code\'s configuration directory (default ~/.claude).' }
];

function wrap(text: string, width: number, indent: string): string[] {
    const lines: string[] = [];
    let line = '';
    for (const word of text.split(/\s+/)) {
        if (line && line.length + 1 + word.length > width) {
            lines.push(indent + line);
            line = word;
        } else {
            line = line ? `${line} ${word}` : word;
        }
    }
    if (line) {
        lines.push(indent + line);
    }
    return lines;
}

export function getHelpText(version: string): string {
    const lines = [
        `ccstatusline ${version}: a customizable status line for Claude Code`,
        '',
        'Usage:',
        '  ccstatusline [--config FILE]         open the editor (on a terminal)',
        '  JSON | ccstatusline [--config FILE]  print the status line for JSON',
        '  ccstatusline OPTION',
        '',
        'Options:'
    ];
    for (const option of CLI_OPTIONS) {
        lines.push(`  ${option.flags.join(', ')}${option.argument ? ` ${option.argument}` : ''}`);
        lines.push(...wrap(option.description, 72, '      '));
    }
    lines.push('', 'Environment:');
    for (const variable of CLI_ENVIRONMENT) {
        lines.push(`  ${variable.name}`);
        lines.push(...wrap(variable.description, 72, '      '));
    }
    lines.push('', 'See ccstatusline(1) and docs/USAGE.md for the widgets and their settings.');
    return lines.join('\n');
}

/** Whether the arguments ask for help: --help or -h. */
export function wantsHelp(args: string[]): boolean {
    return args.includes('--help') || args.includes('-h');
}
