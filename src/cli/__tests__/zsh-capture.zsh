# Prints TAG<TAB>MATCH for each match zsh offers for a command line, from a
# zsh -f in a pty that loads the completions in a directory.
# usage: zsh -f zsh-capture.zsh <fpath dir> <command line> <output file>
zmodload zsh/zpty
zpty z env SHELL_HISTORY=off HISTFILE= zsh -f -i
zpty -w z "PROMPT=''; fpath=(${(q)1} \$fpath); autoload -Uz compinit; compinit -u -D"
zpty -w z "compadd() { local -a __hits; builtin compadd -O __hits \"\$@\"; (( \$#__hits )) && print -lr -- \"\${curtag}\"\$'\\t'\${^__hits} >> ${(q)3}; builtin compadd \"\$@\" }"
zpty -w z "bindkey '^I' complete-word"
zpty -n -w z "$2"$'\t'
for i in {1..50}; do [[ -s $3 ]] && break; sleep 0.1; done
sleep 0.3
zpty -d z
