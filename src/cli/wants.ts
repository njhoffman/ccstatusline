// Whether the arguments are for cli/main.ts: --help or -h anywhere, a word
// first (a command, or an unknown one to refuse), or a switch ccstatusline
// does not know (refused there). The status line's own runs start with a
// switch or have no arguments. This module imports nothing, so the status
// line pays nothing for asking.

// The switches of the status line's own runs, as spec.ts documents them
// (src/cli/__tests__/cli.test.ts checks the two agree), and whether each
// takes the next argument as its value. --test-view's VIEW is a word, so it
// needs no entry: words are never switches.
const SWITCHES: Record<string, { value: boolean }> = {
    '--config': { value: true },
    '--hook': { value: false },
    '--serve': { value: false },
    '--serve-status': { value: false },
    '--json': { value: false },
    '--test-view': { value: false },
    '--global': { value: false },
    '-t': { value: true },
    '--version': { value: false },
    '--help': { value: false },
    '-h': { value: false }
};

/** The switches of the status line's own runs: the names, short and long. */
export const KNOWN_SWITCHES = Object.keys(SWITCHES);

// Internal: the detached git review cache refresh and usage refresh, each
// with its own operands (utils/git-review-cache.ts, utils/usage-refresh.ts),
// and the TUI child a dev reload supervisor starts (utils/dev-reload.ts).
// None is documented.
export const INTERNAL_REFRESH_SWITCH = '--internal-refresh-git-review-cache';
export const INTERNAL_USAGE_REFRESH_SWITCH = '--internal-refresh-usage-cache';
export const INTERNAL_DEV_RELOAD_CHILD_PREFIX = '--ccstatusline-dev-reload-child=';

/**
 * The first switch in args that ccstatusline does not know, or undefined.
 * A value after a switch that takes one is skipped, whatever it looks like.
 * A lone - is an operand, not a switch.
 */
export function findUnknownSwitch(args: string[]): string | undefined {
    if (args.includes(INTERNAL_REFRESH_SWITCH) || args.includes(INTERNAL_USAGE_REFRESH_SWITCH)) {
        return undefined;
    }
    const split = splitValueSwitches(args);
    for (let i = 0; i < split.length; i++) {
        const arg = split[i] ?? '';
        if (!arg.startsWith('-') || arg === '-' || arg.startsWith(INTERNAL_DEV_RELOAD_CHILD_PREFIX)) {
            continue;
        }
        const known = SWITCHES[arg];
        if (!known) {
            return arg;
        }
        if (known.value) {
            i++;
        }
    }
    return undefined;
}

export function wantsCli(args: string[]): boolean {
    const [first] = args;
    return args.includes('--help')
        || args.includes('-h')
        || (first !== undefined && first !== '' && !first.startsWith('-'))
        || findUnknownSwitch(args) !== undefined;
}

/**
 * The arguments with --config=FILE and --test-view=VIEW split in two, the
 * way the rest of ccstatusline reads them.
 */
export function splitValueSwitches(args: string[]): string[] {
    return args.flatMap((arg) => {
        const match = /^(--config|--test-view)=(.*)$/s.exec(arg);
        return match ? [match[1] ?? '', match[2] ?? ''] : [arg];
    });
}
