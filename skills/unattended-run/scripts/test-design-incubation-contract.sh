#!/bin/sh
set -eu

skill_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
repo_root=$(CDPATH= cd -- "$skill_dir/../.." && pwd)
skill="$skill_dir/SKILL.md"
reference="$skill_dir/references/design-incubation.md"
design_doc="$repo_root/skills/design-doc/SKILL.md"

require() {
	pattern=$1
	file=$2
	if ! grep -Eq "$pattern" "$file"; then
		printf 'missing design-incubation contract %s in %s\n' "$pattern" "$file" >&2
		exit 1
	fi
}

require 'Keep design work moving' "$design_doc"
require 'unattended-run.*default at task start' "$design_doc"
require 'completed challenge or review output as a continuation event' "$design_doc"
require 'reuse compatible continuity' "$design_doc"
require 'development-loop' "$design_doc"
require 'Design-incubation mode' "$skill"
require '30-minute.*liveness and recovery backstop' "$skill"
require 'not create the normal hourly progress and four-hour charter pair' "$skill"
require 'design_progress' "$reference"
require 'interval=30m' "$reference"
require 'Design cycle:.*DESIGN_CYCLE' "$reference"
require 'waiting_user' "$reference"
require 'Keep user requests visible' "$reference"
require 'Repeat the pending question in this reply' "$reference"
require 'without creating another reminder' "$reference"
require 'increments and persists it before delivery' "$reference"
require 'idle.*steering' "$reference"
require 'activation' "$reference"
require 'handoff_pending' "$reference"
require 'let `development-loop` choose attended or unattended execution' "$reference"
require 'normal hourly progress' "$reference"
require 'four-hour charter reminders' "$reference"
require 'before stopping the design reminder' "$reference"
require 'leaving unrelated schedules untouched' "$reference"
require 'implementation-objective delivery is interrupted' "$reference"
require 'implementation_objective_handoff' "$reference"
require 'handoff_id' "$reference"
require 'status: prepared' "$reference"
require 'receipt: null' "$reference"
require 'submitted' "$reference"
require 'fallback_pending' "$reference"
require 'fallback_delivered' "$reference"
require 'fallback_notice_id' "$reference"
require 'pending event contains' "$reference"
require 'hashing that delivered' "$reference"
require 'exact canonical objective' "$reference"
require 'idle.*steering' "$reference"
require 'session transcript' "$reference"
require 'ambiguousSideEffect' "$reference"
require 'automatically retry a terminal failure' "$reference"
require 'that was not submitted' "$reference"
require 'unresolved implementation-objective handoff' "$skill"
require 'deduplication identity' "$skill"

printf 'design incubation contract ok\n'
