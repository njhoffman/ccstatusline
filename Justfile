# ccstatusline (this fork): install builds dist/ and puts the command on PATH.

bindir := env_var_or_default("XDG_BIN_HOME", env_var("HOME") / ".local/bin")
datadir := env_var_or_default("XDG_DATA_HOME", env_var("HOME") / ".local/share")

# list recipes
default:
    @just --list

# dependencies from bun.lock, `bun run build` (dist/ is not tracked), then ~/.local/bin/ccstatusline -> dist/ccstatusline.js and ccstatusline-client -> dist/ccstatusline-client (refuses to replace anything that is not a symlink), the man page and the bash and zsh completions
install:
    #!/usr/bin/env bash
    set -euo pipefail
    command -v bun >/dev/null || { echo "install: bun not found (~/.shell's deploy installs it)" >&2; exit 1; }
    bun install --frozen-lockfile
    bun run build
    mkdir -p "{{ bindir }}"
    for pair in ccstatusline:ccstatusline.js ccstatusline-client:ccstatusline-client; do
      src="$(pwd -P)/dist/${pair#*:}"
      dest="{{ bindir }}/${pair%%:*}"
      [[ -f $src ]] || { echo "install: the build left no $src" >&2; exit 1; }
      if [[ -e "$dest" && ! -L "$dest" ]]; then
        echo "install: $dest exists and is not a symlink; remove it first" >&2
        exit 1
      fi
      ln -sfn "$src" "$dest"
      echo "$dest -> $src"
    done
    just install-docs

# the man page to ~/.local/share/man/man1 and the completions to ~/.local/share/{bash-completion/completions,zsh/site-functions}, from the build (`ccstatusline manpage`, `ccstatusline completion zsh|bash`)
install-docs:
    #!/usr/bin/env bash
    set -euo pipefail
    build=dist/ccstatusline.js
    [[ -f $build ]] || { echo "install-docs: no $build; run just install" >&2; exit 1; }
    tmp=$(mktemp -d)
    trap 'rm -rf "$tmp"' EXIT
    node "$build" manpage >"$tmp/ccstatusline.1"
    node "$build" completion bash >"$tmp/ccstatusline.bash"
    node "$build" completion zsh >"$tmp/_ccstatusline"
    install -Dm644 "$tmp/ccstatusline.1" "{{ datadir }}/man/man1/ccstatusline.1"
    install -Dm644 "$tmp/ccstatusline.bash" "{{ datadir }}/bash-completion/completions/ccstatusline"
    install -Dm644 "$tmp/_ccstatusline" "{{ datadir }}/zsh/site-functions/_ccstatusline"
    echo "man page and completions in {{ datadir }}"

# write docs/ccstatusline.1, completions/ and README.md's usage block from src/cli/spec.ts (a test fails while they differ)
cli-docs:
    bun run scripts/cli-docs.ts

# the test suite, through test-progress when it is installed (TEST_PROGRESS_MODE=pane|events|bar|live picks its view); args go to bun test
[positional-arguments]
test *args:
    #!/usr/bin/env bash
    set -euo pipefail
    if command -v test-progress >/dev/null; then
      exec test-progress run -- bun test "$@"
    fi
    exec bun test "$@"

# set the release version in package.json and the plugin manifests and roll CHANGELOG.md's [Unreleased] into it (LEVEL: patch, minor, major or X.Y.Z), then check the sites agree
bump level:
    bun run scripts/bump-version.ts {{ level }}
    bun test src/__tests__/version-sites.test.ts

# exit 1 when the link or the build is missing, or the build is stale: its version differs from package.json, or a source file is newer (deploy reinstalls then)
install-check:
    #!/usr/bin/env bash
    set -euo pipefail
    build=dist/ccstatusline.js
    [[ -f $build ]] || { echo "install-check: no $build" >&2; exit 1; }
    [[ $(readlink -f "{{ bindir }}/ccstatusline") == "$(pwd -P)/$build" ]] || { echo "install-check: {{ bindir }}/ccstatusline does not link to $build" >&2; exit 1; }
    want=$(sed -n 's/^  "version": "\(.*\)",$/\1/p' package.json)
    have=$(bun "$build" --version 2>/dev/null || true)
    [[ $have == "$want" ]] || { echo "install-check: $build is ${have:-unreadable}, package.json is $want" >&2; exit 1; }
    newer=$(find src package.json bun.lock -newer "$build" -type f -print -quit)
    [[ -z $newer ]] || { echo "install-check: $newer is newer than $build" >&2; exit 1; }
