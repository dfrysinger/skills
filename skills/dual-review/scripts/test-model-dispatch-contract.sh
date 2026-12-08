#!/bin/sh
# Reviewer models must be resolved from the host and passed explicitly at
# dispatch without asking the user to approve them. An omitted model lets both
# slots inherit the parent session's model.
set -eu

skill_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
skill="$skill_dir/SKILL.md"
prose=$(tr -s '\n' ' ' < "$skill")

require_line() {
	if ! grep -Eq "$1" "$skill"; then
		printf 'missing required table row %s in %s\n' "$1" "$skill" >&2
		exit 1
	fi
}

require() {
	if ! printf '%s' "$prose" | grep -Eq "$1"; then
		printf 'missing required contract %s in %s\n' "$1" "$skill" >&2
		exit 1
	fi
}

reject() {
	if printf '%s' "$prose" | grep -Eiq "$1"; then
		printf 'found forbidden contract %s in %s\n' "$1" "$skill" >&2
		exit 1
	fi
}

require_line '^\| A \| latest Claude Opus \|'
require_line '^\| Copilot CLI \| `code-review` agent, `model: <resolved Opus ID>`, `background` \| `code-review` agent, `model: <resolved GPT ID>`, `background` \|'

require 'pass each resolved model ID explicitly in its dispatch'
require 'omits its model inherits the parent session'
require 'explicit user model choice or host policy takes precedence'
require 'execution metadata, not reviewer self-labels'

reject 'Opus [0-9]'
reject 'claude-opus-[0-9]'
reject '(ask|confirm with) the user (to|for|about|before)[^.]*model'

printf 'dual-review model dispatch contract: ok\n'
