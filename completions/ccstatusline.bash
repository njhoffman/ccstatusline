# bash completion for ccstatusline; `just install` puts it in
# ~/.local/share/bash-completion/completions/ccstatusline. The options follow
# src/utils/cli-help.ts.

_ccstatusline() {
  local cur prev
  cur=${COMP_WORDS[COMP_CWORD]}
  prev=${COMP_WORDS[COMP_CWORD-1]}
  local options='--config --hook --serve --test-view --version --help -h'
  local modes='off right bottom left top compact-bottom compact-top verbose notify default next toggle'

  case $prev in
    --config)
      mapfile -t COMPREPLY < <(compgen -f -- "$cur")
      return
      ;;
    --test-view)
      mapfile -t COMPREPLY < <(compgen -W "$modes --global -t" -- "$cur")
      return
      ;;
  esac

  local word
  for word in "${COMP_WORDS[@]:1:COMP_CWORD-1}"; do
    if [[ $word == --test-view ]]; then
      mapfile -t COMPREPLY < <(compgen -W "$modes --global -t" -- "$cur")
      return
    fi
  done

  mapfile -t COMPREPLY < <(compgen -W "$options" -- "$cur")
}

complete -o default -F _ccstatusline ccstatusline
