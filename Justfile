# ccstatusline (this fork): install builds dist/ and puts the command on PATH.

bindir := env_var_or_default("XDG_BIN_HOME", env_var("HOME") / ".local/bin")

# list recipes
default:
    @just --list

# dependencies from bun.lock, `bun run build` (dist/ is not tracked), then ~/.local/bin/ccstatusline -> dist/ccstatusline.js; refuses to replace anything that is not a symlink
install:
    #!/usr/bin/env bash
    set -euo pipefail
    command -v bun >/dev/null || { echo "install: bun not found (~/.shell's deploy installs it)" >&2; exit 1; }
    bun install --frozen-lockfile
    bun run build
    src="$(pwd -P)/dist/ccstatusline.js"
    [[ -f $src ]] || { echo "install: the build left no $src" >&2; exit 1; }
    dest="{{ bindir }}/ccstatusline"
    mkdir -p "${dest%/*}"
    if [[ -e "$dest" && ! -L "$dest" ]]; then
      echo "install: $dest exists and is not a symlink; remove it first" >&2
      exit 1
    fi
    ln -sfn "$src" "$dest"
    echo "$dest -> $src"

# the test suite, through test-progress when it is installed (TEST_PROGRESS_MODE=pane|events|bar|live picks its view); args go to bun test
[positional-arguments]
test *args:
    #!/usr/bin/env bash
    set -euo pipefail
    if command -v test-progress >/dev/null; then
      exec test-progress run -- bun test "$@"
    fi
    exec bun test "$@"

# exit 1 when the link or the build is missing (deploy reinstalls then)
install-check:
    #!/usr/bin/env bash
    set -euo pipefail
    [[ -f dist/ccstatusline.js ]]
    [[ $(readlink -f "{{ bindir }}/ccstatusline") == "$(pwd -P)/dist/ccstatusline.js" ]]
