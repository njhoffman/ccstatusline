// Whether the arguments are for cli/main.ts: --help or -h anywhere, or a word
// first (a command, or an unknown one to refuse). The status line's own runs
// start with a switch or have no arguments. This module imports nothing, so
// the status line pays nothing for asking.

export function wantsCli(args: string[]): boolean {
    const [first] = args;
    return args.includes('--help') || args.includes('-h') || (first !== undefined && first !== '' && !first.startsWith('-'));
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
