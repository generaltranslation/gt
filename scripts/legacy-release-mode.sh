#!/usr/bin/env bash
set -euo pipefail

test ! -f .changeset/pre.json
jq -e '.baseBranch == "maintenance/pre-v12"' .changeset/config.json > /dev/null

# Match @changesets/read, which ignores hidden files and any casing of README.md.
if [[ -n "$(find .changeset -maxdepth 1 -name '*.md' ! -name '.*' ! -iname README.md -print -quit)" ]]; then
  echo version
elif ! git diff --quiet --diff-filter=D HEAD^1 HEAD -- '.changeset/*.md' ':!.changeset/README.md'; then
  echo publish
fi
