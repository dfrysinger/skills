#!/bin/sh
set -eu

skill_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
repo_root=$(CDPATH= cd -- "$skill_dir/../.." && pwd)
skill="$skill_dir/SKILL.md"
template="$skill_dir/references/brief-template.md"
rollback="$skill_dir/references/legacy-schedule-rollback.md"
development_loop="$repo_root/skills/development-loop/SKILL.md"

require() {
	pattern=$1
	file=$2
	if ! grep -Eq "$pattern" "$file"; then
		printf 'missing required contract %s in %s\n' "$pattern" "$file" >&2
		exit 1
	fi
}

reject() {
	pattern=$1
	file=$2
	if grep -Eq "$pattern" "$file"; then
		printf 'found retired contract %s in %s\n' "$pattern" "$file" >&2
		exit 1
	fi
}

require '[Ee]vent-driven governance' "$skill"
require 'interval=4h' "$skill"
require 'interval=1h' "$skill"
require 'alone never makes a challenge due' "$skill"
require 'Migrate at the next safe phase boundary' "$skill"
require 'stale, missing, duplicated' "$skill"
require 'no legacy' "$skill"
require 'charter_check.*4h' "$skill"
require 'progress.*1h' "$skill"
require 'both returned IDs' "$skill"
require 'confirmed four-hour check live as the recovery path' "$skill"
require 'mark progress pending' "$skill"
require '^## Keep the governing workflow active' "$skill"
require 'Invoke and' "$skill"
require 'follow the governing skill if it is not already active' "$skill"
require 'for engineering work' "$skill"
require 'technical sequencing, design and challenge gates' "$skill"
reject '^## Core rule: real end-to-end runs drive the run' "$skill"
require 'Use this for every work task' "$skill"
reject 'before every staging run|before a staging run|before staging runs' "$skill"
require 'first research how teammates' "$skill"
require '^## Try to unblock the work before escalating' "$skill"
require 'task-owned schedule' "$skill"
require 'List all active schedules' "$skill"
require 'autopilot may remain selected' "$skill"
require 'Do not enqueue.*/autopilot off' "$skill"
reject 'never in front' "$skill"
reject 'do not turn it.*off as cleanup' "$skill"
require 'rubber-duck pass' "$skill"
require 'Record each real stall' "$skill"
require 'even when' "$skill"
require 'ALL independent ready' "$skill"
require 'four-hour charter check' "$skill"
require 'without a mandatory audit or task switch' "$skill"
require 'every scope left unowned' "$skill"
require 'stop BOTH registered' "$skill"
require 'completed migration' "$skill"
require 'Existing event triggers remain' "$skill"
require 'throughout rollback' "$skill"
require 'legacy charter re-brief/challenge' "$skill"
require 'Re-list and require exactly one matching schedule' "$skill"
require '^## Keep user requests visible' "$skill"
require 'After every scheduled prompt' "$skill"
require 'Action needed from you:' "$skill"
require 'full non-secret' "$skill"
require 'Repeat the request in this conversation, not the underlying operation' "$skill"
require 'satisfied, withdrawn or superseded' "$skill"
require 'Keep user requests visible' "$template"
require 'Invoke `unattended-run` if that rule' "$template"
reject '\.\./SKILL\.md#keep-user-requests-visible' "$template"

require 'interval: 4h' "$template"
require 'interval: 1h' "$template"
require 'charter_check:' "$template"
require 'progress:' "$template"
require 'Mark second-hand incidents unverified' "$template"
require 'each four-hour charter' "$template"
require 'without a mandatory audit' "$template"
require 'run start' "$template"
require 'compaction or resumption' "$template"
require 'candidate movement' "$template"
require 'phase boundary' "$template"
require 'failure' "$template"
require 'ownership handoff' "$template"
require 'material user direction' "$template"
require 'Time passing alone never makes a challenge due' "$template"
require 'Invoke and follow `<GOVERNING_SKILL>` if it is not active' "$template"
reject 'staging runs, including tests and deployments' "$template"
require 'at design' "$template"
require 'first research how teammates' "$template"
require 'every task-owned reminder' "$template"
reject 'never in front' "$template"
require 'unattended-run.*default' "$development_loop"
require 'liveness schedule' "$development_loop"
require 'Event-driven' "$development_loop"
require 'material challenges remain' "$development_loop"
require 'At task start, resumption, phase/candidate movement, failure, handoff, material' "$development_loop"
require 'direction or a wait, audit the critical path' "$development_loop"

require 'manage_schedule action=create interval=2h' "$rollback"
require 'manage_schedule action=create interval=8h' "$rollback"
require 'Rollback only' "$rollback"

reject 'interval=2h' "$skill"
reject 'interval=8h' "$skill"
reject 'interval: 2h' "$template"
reject 'interval: 8h' "$template"
reject '^  constraint_challenge:' "$template"
reject '^  liveness:' "$template"
reject 'select the cheapest evidence-backed next action' "$skill"
reject 'hourly idle-frontier nudge' "$template"
reject 'every hourly progress nudge while' "$template"
reject 'live eight-hour challenge schedule' "$development_loop"
reject 'scheduled challenge due' "$development_loop"
reject 'scheduled-challenge tick' "$development_loop"

four_hour_prompt=$(sed -n '/manage_schedule action=create interval=4h/,/^```/p' "$skill")
hourly_prompt=$(sed -n '/manage_schedule action=create interval=1h/,/^```/p' "$skill")
printf '%s\n' "$four_hour_prompt" | grep -q "Invoke the charter's governing skill"
printf '%s\n' "$four_hour_prompt" | grep -q 'critical-path audit against the plan'
printf '%s\n' "$four_hour_prompt" | grep -q 'reconcile BOTH charter registry entries'
printf '%s\n' "$four_hour_prompt" | grep -q 'ALL independent ready'
printf '%s\n' "$hourly_prompt" | grep -q 'Keep going on the work already underway'
printf '%s\n' "$hourly_prompt" | grep -q 'Use safe parallelism'
printf '%s\n' "$hourly_prompt" | grep -q 'first research how teammates'
printf '%s\n' "$hourly_prompt" | grep -q 'constraint-challenge'
printf '%s\n' "$hourly_prompt" | grep -q 'entry in <charter-path> and invoke that skill'
printf '%s\n' "$four_hour_prompt" | grep -q "use development-loop's audit when it governs"
require 'Review follows code changes, not test invocations' "$development_loop"
require 'unchanged staging build' "$development_loop"
reject 'Every staging run|before every staging run|even if.*nothing is deployed' "$development_loop"
printf '%s\n' "$four_hour_prompt" | grep -q 'research how teammates'
printf '%s\n' "$four_hour_prompt" | grep -q 'Keep user requests visible'
printf '%s\n' "$hourly_prompt" | grep -q 'Keep user requests visible'
if printf '%s\n' "$hourly_prompt" | grep -Eq 'current plan baton|Run development-loop.*audit|Reconcile each active owner|Complete this audit before'; then
	printf 'hourly prompt must not require a plan audit\n' >&2
	exit 1
fi

printf 'event-driven unattended contract ok\n'
