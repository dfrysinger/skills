#!/bin/sh
# Reviewer models must be resolved from the host and passed explicitly at
# dispatch, without a per-run approval request. An omitted model lets both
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

require 'latest available Claude Opus for A'
require "resolved from the host's model list"
require 'Pass each model ID explicitly in its dispatch, with no per-run approval request'
require 'omitted model can inherit the parent session'
require 'Explicit user model choices and host policy take precedence'
require 'execution metadata, not reviewer self-labels'

reject 'Opus [0-9]'
reject 'claude-opus-[0-9]'
reject '(ask|confirm with) the user (to|for|about|before)[^.]*model'

printf 'dual-review model dispatch contract: ok\n'
