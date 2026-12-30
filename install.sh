#!/usr/bin/env bash
# Sets Bobot up on this computer. Safe to run again after an update.
#   ./install.sh                      build and link the `bobot` command
#   ./install.sh --design-system DIR  build the design system from a local checkout
#   ./install.sh --service            also start Bobot when you log in (macOS)
set -euo pipefail
cd "$(dirname "$0")"
DS="$HOME/Documents/scicom-design-system"
DS_VERSION=0.10.1  # the version the dashboard was built and checked with
SERVICE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --design-system) DS="$2"; shift 2 ;;
    --service) SERVICE=1; shift ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done
need() { command -v "$1" >/dev/null || { echo "Missing: $1. $2" >&2; exit 1; }; }
need uv "Install it from https://docs.astral.sh/uv/"
need node "Install Node 22.12 or later"
node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 12) ? 0 : 1)' \
  || { echo "Node $(node --version) is too old. Install Node 22.12 or later" >&2; exit 1; }
need npm "It comes with Node"
need claude "Install Claude Code from https://claude.com/claude-code and sign in"

uv sync --quiet

# The design system is private to the company, so it is never in this repository.
if [ ! -f vendor/scicom-design-system.tgz ]; then
  mkdir -p vendor
  TMP="$(mktemp -d)"
  trap 'rm -rf "$TMP"' EXIT
  if [ -f "$DS/packages/design-system/package.json" ]; then
    echo "Building the design system from $DS"
    # Built in a copy, so your checkout stays as it is
    rsync -a --exclude node_modules --exclude .git --exclude dist "$DS/" "$TMP/ds/"
    PNPM="$(node -p "require('$TMP/ds/package.json').packageManager")"
    (cd "$TMP/ds" && npx -y "$PNPM" install --frozen-lockfile --filter @aies-application/scicom-design-system \
      && npx -y "$PNPM" --filter @aies-application/scicom-design-system build) >"$TMP/log" 2>&1 || { tail -30 "$TMP/log" >&2; exit 1; }
    (cd "$TMP/ds/packages/design-system" && npm pack --silent --pack-destination "$TMP" >/dev/null)
  else
    echo "Downloading the design system from GitHub Packages (needs GITHUB_TOKEN with read:packages)"
    : "${GITHUB_TOKEN:?Set GITHUB_TOKEN, or pass --design-system DIR, or put the package at vendor/scicom-design-system.tgz}"
    printf '%s\n' '@aies-application:registry=https://npm.pkg.github.com' '//npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}' >"$TMP/.npmrc"
    (cd "$TMP" && npm pack --silent "@aies-application/scicom-design-system@$DS_VERSION" >/dev/null)
  fi
  mv "$TMP"/aies-application-scicom-design-system-*.tgz vendor/scicom-design-system.tgz
fi

# The lock file has no checksum for the design system, because each build of it differs.
# A newer design system may need other packages than the lock file lists: then install without it.
(cd web && { npm ci --no-audit --no-fund --silent || npm install --no-package-lock --no-audit --no-fund --silent; } && npm run --silent build)

mkdir -p "$HOME/.local/bin"
LINK="$HOME/.local/bin/bobot"
OURS=0  # a link to this or another copy of Bobot may be replaced, anything else not
if [ -L "$LINK" ]; then
  TARGET="$(readlink "$LINK")"
  if grep -qs '^name = "bobot"' "${TARGET%/.venv/bin/bobot}/pyproject.toml"; then OURS=1; fi
fi
if { [ -e "$LINK" ] || [ -L "$LINK" ]; } && [ "$OURS" = 0 ]; then echo "$LINK exists and is not Bobot's. Move it away and run this again." >&2; exit 1; fi
ln -sfn "$PWD/.venv/bin/bobot" "$LINK"
if [ "$SERVICE" = 1 ]; then .venv/bin/bobot service on; fi
echo "Ready. Start it with: bobot"
