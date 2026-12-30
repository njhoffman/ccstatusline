import {
    COMMANDS,
    MAIN,
    PROGRAM,
    type Command,
    type Completer,
    type Follower,
    type Row,
    type Switch
} from './spec';
import { widgetRows } from './widget-pages';

// The zsh and bash completions, from the spec: ccstatusline completion
// zsh|bash prints them, and completions/ keeps the same text.

/** A single-quoted shell word. */
function quote(text: string): string {
    return `'${text.replace(/'/g, '\'\\\'\'')}'`;
}

/** Text inside the [description] of an _arguments spec. */
function bracketed(text: string): string {
    return text.replace(/[\\[\]]/g, '\\$&');
}

/** A _describe entry: the word (its colons escaped), then its description. */
function described([word, text]: Row): string {
    return quote(`${word.replace(/:/g, '\\:')}:${text}`);
}

function zshFunctionName(name: string): string {
    return `_${PROGRAM}_${name.replace(/-/g, '_')}`;
}

/** The _arguments action for a completer, and the helper functions it needs. */
function zshAction(completer: Completer, name: string, helpers: Map<string, string[]>, tag = name): string {
    switch (completer.kind) {
        case 'files':
            return `_files -g ${quote(`${completer.glob}(-.)`)}`;
        case 'tmux-pane': {
            const fn = zshFunctionName('panes');
            helpers.set(fn, [
                '# the tmux panes: the id, then where it is and what runs in it',
                `${fn}() {`,
                '  local -a panes',
                '  panes=(${(f)"$(tmux list-panes -a -F \'#{pane_id}:#{session_name} #{window_index}.#{pane_index} #{pane_current_command}\' 2>/dev/null)"})',
                '  _describe -t panes pane panes "$@"',
                '}'
            ]);
            return fn;
        }
        case 'groups': {
            const fn = zshFunctionName(name);
            helpers.set(fn, [
                `# ${completer.groups.map(group => group.tag).join(' and ')}, each a group of its own`,
                `${fn}() {`,
                '  local ret=1',
                ...completer.groups.flatMap(group => [
                    `  local -a ${group.tag}=(${group.words.map(described).join(' ')})`,
                    `  _describe -t ${group.tag} ${group.label} ${group.tag} "$@" && ret=0`
                ]),
                '  return ret',
                '}'
            ]);
            return fn;
        }
        case 'words': {
            const fn = zshFunctionName(name);
            const wordTag = completer.tag ?? tag;
            helpers.set(fn, [
                `${fn}() {`,
                `  local -a words=(${completer.words.map(described).join(' ')})`,
                `  _describe -t ${wordTag}s ${wordTag} words "$@"`,
                '}'
            ]);
            return fn;
        }
    }
}

/** The words a follower offers: the widget types, the only follower there is. */
function followerWords(_follower: Follower): Row[] {
    return widgetRows();
}

/** _arguments specs of a switch: its forms as exclusive alternatives, a value after = or as the next word. */
function zshSwitch(option: Switch, helpers: Map<string, string[]>): string[] {
    const forms = [option.short ? `-${option.short}` : null, option.long ? `--${option.long}` : null].filter((form): form is string => form !== null);
    const exclusive = option.alone ? '(- *)' : forms.length > 1 ? `(${forms.join(' ')})` : '';
    const description = `[${bracketed(option.description)}]`;
    const value = option.value
        ? `${option.optionalValue ? '::' : ':'}${option.value.toLowerCase()}:${option.complete ? zshAction(option.complete, option.long ?? option.short ?? 'value', helpers, option.value.toLowerCase()) : ' '}`
        : '';
    return forms.map(form => quote(`${exclusive}${form}${option.value && form.startsWith('--') ? '=' : ''}${description}${value}`));
}

function zshArguments(specs: string[]): string[] {
    return ['  _arguments -S \\', ...specs.map((spec, i) => `    ${spec}${i < specs.length - 1 ? ' \\' : ''}`)];
}

function zshCommand(command: Command, helpers: Map<string, string[]>): string[] {
    const help: Switch = { long: 'help', short: 'h', description: 'Print this help and exit', alone: true };
    const specs = [...command.switches, help].flatMap(option => zshSwitch(option, helpers));
    if (command.operand) {
        const tag = command.name === 'help' ? 'command' : 'argument';
        specs.push(quote(`1:${tag}:${zshAction(command.operand, `${command.name}_args`, helpers, tag)}`));
    }
    if (command.follower) {
        const { after, tag, label } = command.follower;
        const fn = zshFunctionName(`${command.name}_${after}`);
        helpers.set(fn, [
            `# after ${command.name} ${after}: ${label}s`,
            `${fn}() {`,
            `  [[ \${words[2]} == ${after} ]] || return 1`,
            `  local -a ${tag}=(${followerWords(command.follower).map(described).join(' ')})`,
            `  _describe -t ${tag} ${quote(label)} ${tag} "$@"`,
            '}'
        ]);
        specs.push(quote(`2:${label}:${fn}`));
    }
    return [`${zshFunctionName(`cmd_${command.name}`)}() {`, ...zshArguments(specs), '}'];
}

export function renderZsh(): string {
    const helpers = new Map<string, string[]>();
    const commandsFn = zshAction({ kind: 'words', words: COMMANDS.map((command): Row => [command.name, command.summary]) }, 'commands', helpers, 'command');
    const commandFunctions = COMMANDS.flatMap(command => [...zshCommand(command, helpers), '']);
    const mainSpecs = MAIN.switches.filter(option => !option.after).flatMap(option => zshSwitch(option, helpers));
    const viewSwitch = MAIN.switches.find(option => option.long === 'test-view');
    const viewsFn = viewSwitch?.complete ? zshAction(viewSwitch.complete, 'test-view', helpers, 'view') : '';
    const panesFn = zshAction({ kind: 'tmux-pane' }, 'panes', helpers);
    const testView = MAIN.switches
        .filter(option => option.after === 'test-view')
        .map(option => described([option.long ? `--${option.long}` : `-${option.short ?? ''}`, option.description]));
    const names = COMMANDS.map(command => command.name).join('|');

    return [
        `#compdef ${PROGRAM}`,
        '',
        `# zsh completion for ${PROGRAM}, generated by \`${PROGRAM} completion zsh\` from`,
        '# src/cli/spec.ts; `just install` puts it in ~/.local/share/zsh/site-functions.',
        '',
        ...[...helpers.values()].flatMap(lines => [...lines, '']),
        ...commandFunctions,
        `_${PROGRAM}() {`,
        '  if (( CURRENT > 2 )); then',
        '    case $words[2] in',
        `      ${names})`,
        '        local cmd=$words[2]',
        `        curcontext="\${curcontext%:*:*}:${PROGRAM}-$cmd:"`,
        '        shift words',
        '        (( CURRENT-- ))',
        `        ${zshFunctionName('cmd_')}$cmd`,
        '        return',
        '        ;;',
        '    esac',
        '  fi',
        '  # past --test-view and its view: the switches that go with it, or a view',
        '  integer view=${words[(I)--test-view(|=*)]}',
        '  if (( view )) && { (( view < CURRENT - 1 )) || { [[ ${words[view]} == --test-view=* ]] && (( view < CURRENT )) } }; then',
        '    if [[ ${words[CURRENT-1]} == -t ]]; then',
        `      ${panesFn}`,
        '      return',
        '    fi',
        `    local -a switches=(${testView.join(' ')})`,
        '    _describe -t options switch switches',
        `    ${viewsFn}`,
        '    return',
        '  fi',
        '  local -a specs=(',
        ...mainSpecs.map(spec => `    ${spec}`),
        '  )',
        `  (( CURRENT == 2 )) && specs+=('1:command:${commandsFn}')`,
        '  _arguments -S $specs',
        '}',
        '',
        `_${PROGRAM} "$@"`,
        ''
    ].join('\n');
}

function words(list: Row[] | undefined): string {
    return (list ?? []).map(([word]) => word).join(' ');
}

/** The words a completer offers, every group's together; none for files and panes. */
function completerWords(completer: Completer | undefined): string {
    if (completer?.kind === 'words') {
        return words(completer.words);
    }
    if (completer?.kind === 'groups') {
        return completer.groups.map(group => words(group.words)).join(' ');
    }
    return '';
}

export function renderBash(): string {
    const forms = (option: Switch) => [option.short ? `-${option.short}` : null, option.long ? `--${option.long}` : null].filter(Boolean).join(' ');
    const main = MAIN.switches.filter(option => !option.after).map(forms).join(' ');
    const testView = MAIN.switches.filter(option => option.after === 'test-view').map(forms).join(' ');
    const viewSwitch = MAIN.switches.find(option => option.long === 'test-view');
    const views = completerWords(viewSwitch?.complete);
    const commandCases = COMMANDS.flatMap((command) => {
        const operand = completerWords(command.operand);
        const switches = [...command.switches.map(forms), '-h --help'].join(' ');
        const first = `(( COMP_CWORD == 2 )) && mapfile -t COMPREPLY < <(compgen -W ${quote(`${operand} ${switches}`.trim())} -- "$cur")`;
        if (!command.follower) {
            return [`    ${command.name}) ${first}; return ;;`];
        }
        const { after } = command.follower;
        const followers = words(followerWords(command.follower));
        return [
            `    ${command.name})`,
            `      ${first}`,
            `      (( COMP_CWORD == 3 )) && [[ \${COMP_WORDS[2]} == ${after} ]] && mapfile -t COMPREPLY < <(compgen -W ${quote(followers)} -- "$cur")`,
            '      return',
            '      ;;'
        ];
    });

    return [
        `# bash completion for ${PROGRAM}, generated by \`${PROGRAM} completion bash\` from`,
        '# src/cli/spec.ts; `just install` puts it in',
        '# ~/.local/share/bash-completion/completions/ccstatusline.',
        '',
        `_${PROGRAM}() {`,
        '  local cur=${COMP_WORDS[COMP_CWORD]} prev=${COMP_WORDS[COMP_CWORD-1]}',
        `  local commands=${quote(COMMANDS.map(command => command.name).join(' '))}`,
        `  local options=${quote(main)}`,
        `  local views=${quote(views)}`,
        '',
        '  case ${COMP_WORDS[1]-} in',
        ...commandCases,
        '  esac',
        '',
        '  case $prev in',
        '    --config)',
        '      mapfile -t COMPREPLY < <(compgen -f -- "$cur")',
        '      return',
        '      ;;',
        '    -t)',
        '      mapfile -t COMPREPLY < <(compgen -W "$(tmux list-panes -a -F \'#{pane_id}\' 2>/dev/null)" -- "$cur")',
        '      return',
        '      ;;',
        '  esac',
        '',
        '  local word',
        '  for word in "${COMP_WORDS[@]:1:COMP_CWORD-1}"; do',
        '    if [[ $word == --test-view* ]]; then',
        `      mapfile -t COMPREPLY < <(compgen -W "$views ${testView}" -- "$cur")`,
        '      return',
        '    fi',
        '  done',
        '',
        '  if (( COMP_CWORD == 1 )); then',
        '    mapfile -t COMPREPLY < <(compgen -W "$commands $options" -- "$cur")',
        '  else',
        '    mapfile -t COMPREPLY < <(compgen -W "$options" -- "$cur")',
        '  fi',
        '}',
        '',
        `complete -o default -F _${PROGRAM} ${PROGRAM}`,
        ''
    ].join('\n');
}

export function renderCompletion(shell: string): string | null {
    if (shell === 'zsh') {
        return renderZsh();
    }
    if (shell === 'bash') {
        return renderBash();
    }
    return null;
}
