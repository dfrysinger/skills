#!/usr/bin/env bash
set -euo pipefail

SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/rotate.sh"
HELPER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/rotate-after-turn.sh"
ROOT="$(mktemp -d "${TMPDIR:-/tmp}/rotate-session-test.XXXXXX")"
trap '/bin/rm -rf -- "$ROOT"' EXIT

mkdir -p "$ROOT/home/.copilot/session-state" "$ROOT/tmp" "$ROOT/bin"

cat >"$ROOT/bin/tmux" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
command="$1"
shift
last=""
for value in "$@"; do last="$value"; done
case "$command" in
  display-message)
    case "$last" in
      '#{session_name}') printf '%s\n' "${MOCK_TMUX_SESSION_NAME:-sierra}" ;;
      '#{pane_current_path}') printf '%s\n' "$MOCK_TMUX_CWD" ;;
      *) exit 1 ;;
    esac
    ;;
  new-session)
    /bin/bash -c "$last" &
    printf '%s\n' "$!" >"$MOCK_TMUX_PID_FILE"
    ;;
  kill-session)
    if [ -r "$MOCK_TMUX_PID_FILE" ]; then
      /bin/kill "$(/bin/cat "$MOCK_TMUX_PID_FILE")" 2>/dev/null || true
    fi
    ;;
  select-pane)
    printf '%s\n' "$*" >>"$MOCK_TMUX_CALLS"
    if [ -n "${MOCK_TMUX_BOUNDARY_EVENTS:-}" ] && [ "$1" = -d ] &&
      [ ! -e "$MOCK_TMUX_CALLS.boundary" ]; then
      : >"$MOCK_TMUX_CALLS.boundary"
      printf '%s\n' "$MOCK_TMUX_BOUNDARY_LINE" >>"$MOCK_TMUX_BOUNDARY_EVENTS"
    fi
    ;;
  respawn-pane)
    if [ -n "${MOCK_TMUX_RACE_EVENTS:-}" ]; then
      race_line='{"type":"user.message","data":{"content":"boundary work","delivery":"idle"}}'
      [ -z "${MOCK_TMUX_RACE_LINE:-}" ] || race_line="$MOCK_TMUX_RACE_LINE"
      printf '%s\n' "$race_line" >>"$MOCK_TMUX_RACE_EVENTS"
    fi
    PATH=/usr/bin:/bin /bin/bash "$last" &
    ;;
  *)
    exit 1
    ;;
esac
EOF
chmod +x "$ROOT/bin/tmux"

cat >"$ROOT/bin/ps" <<'EOF'
#!/usr/bin/env bash
if [ "${1:-}" = "-ww" ] && [ "${2:-}" = "-o" ] &&
  [ "${3:-}" = "command=" ]; then
  printf '%s\n' "${MOCK_PS_COMMAND:-$MOCK_COPILOT_BIN --remote --yolo --session-id test-session}"
  exit 0
fi
exec /bin/ps "$@"
EOF
chmod +x "$ROOT/bin/ps"

cat >"$ROOT/fake-copilot.mjs" <<'EOF'
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
if (process.env.MOCK_STARTUP_EXIT) {
  console.error("synthetic startup failure");
  process.exit(Number(process.env.MOCK_STARTUP_EXIT));
}
if (args.includes("--remote") || args.includes("--no-remote")) {
  console.error("synthetic current CLI: remote launch flags were removed");
  process.exit(64);
}
const value = (name) => {
  const equals = args.find((arg) => arg.startsWith(`${name}=`));
  if (equals) return equals.slice(name.length + 1);
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const sessionId = value("--new-session-id");
const prompt = value("--interactive");
const sessionName = value("--name");
if (!sessionId || !prompt || !sessionName) process.exit(2);
const state = join(process.env.HOME, ".copilot", "session-state", sessionId);
mkdirSync(state, { recursive: true });
const events = join(state, "events.jsonl");
const memoryKind = process.env.MOCK_NEW_SESSION_MEMORY_KIND;
writeFileSync(
  events,
  memoryKind
    ? `${JSON.stringify({
        type: "user.message",
        data: {
          content: memoryKind === "content" ? "unexpected work" : "",
          transformedContent: "<memories>synthetic context</memories>",
          ...(memoryKind === "blank" ? {} : { source: "memory" }),
        },
      })}\n`
    : "",
);
if (memoryKind === "delayed") {
  await new Promise((resolve) => setTimeout(resolve, 500));
}
appendFileSync(
  events,
  `${JSON.stringify({
    type: "user.message",
    data: {
      content: prompt,
      delivery: "idle",
      agentMode: value("--mode") ?? "interactive",
      preferVersion: value("--prefer-version"),
      argv: args,
    },
  })}\n${
    process.env.MOCK_NEW_SESSION_EXTRA_MESSAGE
      ? `${JSON.stringify({
          type: "user.message",
          data: { content: "boundary work", delivery: "queued" },
        })}\n`
      : ""
  }${
    process.env.MOCK_NEW_SESSION_AUTOPILOT_NUDGE
      ? `${JSON.stringify({
          type: "user.message",
          data: { content: "", source: "autopilot", isAutopilotContinuation: true },
        })}\n`
      : ""
  }`,
);
EOF
cat >"$ROOT/bin/copilot" <<EOF
#!/bin/sh
exec node "$ROOT/fake-copilot.mjs" "\$@"
EOF
chmod +x "$ROOT/bin/copilot"
export MOCK_COPILOT_BIN="$ROOT/bin/copilot"

wait_for_result() {
  local log="$1"
  local _
  for _ in $(/usr/bin/seq 1 200); do
    grep -q 'RESULT:' "$log" 2>/dev/null && return 0
    /bin/sleep 0.02
  done
  return 1
}

start_rotation() {
  local old="$1"
  local label="$2"
  local prompt="${3:-continue retired session $old}"
  local race_events="${4:-}"
  local extra_new_message="${5:-}"
  local setup_user_message="${6:-}"
  local inbox_inflight="${7:-}"
  local marker_root="${8:-}"
  local agent_mode="${9:-}"
  local historical_prefix="${10:-}"
  local startup_exit="${11:-}"
  local current_tail="${12:-}"
  local memory_kind="${13:-}"
  local control_root="${marker_root:-$ROOT/home/.copilot/session-control}"
  local state="$ROOT/home/.copilot/session-state/$old"
  local input="$ROOT/$label-input.txt"
  local log="$ROOT/$label.log"

  mkdir -p "$state"
  printf '%s' "$historical_prefix" >"$state/events.jsonl"
  printf '%s\n' '{"type":"assistant.turn_start","data":{}}' >>"$state/events.jsonl"
  printf '%s' "$current_tail" >>"$state/events.jsonl"
  if [ -n "$setup_user_message" ]; then
    printf '%s\n' \
      '{"type":"user.message","data":{"content":"setup work","delivery":"steering"}}' \
      >>"$state/events.jsonl"
  fi
  touch "$state/inuse.$$.lock"
  if [ -n "$marker_root" ]; then
    printf '{"root":"%s","generation":"test-generation"}\n' "$marker_root" \
      >"$state/session-control-root.json"
  fi
  if [ -n "$inbox_inflight" ]; then
    mkdir -p "$control_root/processing"
    printf '{"id":"inflight","target":{"sessionId":"%s"}}\n' "$old" \
      >"$control_root/processing/inflight-$old.json"
  fi
  printf '%s' "$prompt" >"$input"

  local mode_args=()
  if [ -n "$agent_mode" ]; then mode_args=(--mode "$agent_mode"); fi
  HOME="$ROOT/home" TMPDIR="$ROOT/tmp" PATH="$ROOT/bin:$PATH" \
    ROTATE_STATE_ROOT="$ROOT/home/.copilot/session-state" \
    ROTATE_LOG="$log" ROTATE_TMUX_BIN="$ROOT/bin/tmux" \
    MOCK_TMUX_CWD="$ROOT" MOCK_TMUX_RACE_EVENTS="$race_events" \
    MOCK_NEW_SESSION_EXTRA_MESSAGE="$extra_new_message" \
    MOCK_NEW_SESSION_MEMORY_KIND="$memory_kind" \
    MOCK_NEW_SESSION_AUTOPILOT_NUDGE="${MOCK_NEW_SESSION_AUTOPILOT_NUDGE:-}" \
    MOCK_TMUX_RACE_LINE="${MOCK_TMUX_RACE_LINE:-}" \
    MOCK_TMUX_BOUNDARY_EVENTS="${MOCK_TMUX_BOUNDARY_EVENTS:-}" \
    MOCK_TMUX_BOUNDARY_LINE="${MOCK_TMUX_BOUNDARY_LINE:-}" \
    MOCK_STARTUP_EXIT="$startup_exit" \
    MOCK_TMUX_PID_FILE="$ROOT/$label-helper.pid" \
    MOCK_TMUX_CALLS="$ROOT/$label-tmux.calls" TMUX_PANE="%test" \
    "$SCRIPT" "$old" "$input" --consume-prompt "${mode_args[@]}" >"$ROOT/$label.out"

  [ ! -e "$input" ]
  printf '%s\t%s\n' "$state" "$log"
}

bash -n "$SCRIPT" "$HELPER"

large_tail="$(node -e '
  console.log(JSON.stringify({
    type: "assistant.message", agentId: "child",
    data: { content: "x".repeat(131072) },
  }));
  process.stdout.write("{\"type\":\"assistant.message\",\"data\":{\"content\":\"partial");
')"
IFS=$'\t' read -r large_state large_log < <(
  start_rotation old-large large 'continue retired session old-large' \
    "" "" "" "" "" "" "" "" "$large_tail"
)
printf '%s\n' '"}}' '{"type":"assistant.turn_end","data":{}}' >>"$large_state/events.jsonl"
wait_for_result "$large_log"
grep -Fq 'seeded through tmux process replacement' "$large_log"

IFS=$'\t' read -r unicode_state unicode_log < <(
  start_rotation old-unicode unicode $'continue retired session old-unicode: caf\303\251'
)
printf '%s\n' '{"type":"assistant.turn_end","data":{}}' >>"$unicode_state/events.jsonl"
wait_for_result "$unicode_log"
grep -Fq 'seeded through tmux process replacement' "$unicode_log"

for memory_kind in empty delayed content blank; do
  IFS=$'\t' read -r memory_state memory_log < <(
    start_rotation "old-memory-$memory_kind" "memory-$memory_kind" \
      "continue retired session old-memory-$memory_kind" \
      "" "" "" "" "" "" "" "" "" "$memory_kind"
  )
  printf '%s\n' '{"type":"assistant.turn_end","data":{}}' >>"$memory_state/events.jsonl"
  wait_for_result "$memory_log"
  case "$memory_kind" in
    empty|delayed)
      grep -Fq 'seeded through tmux process replacement' "$memory_log"
      ;;
    content|blank)
      grep -Fq 'seed or boundary activity was not exact' "$memory_log"
      memory_recovery="$(
        sed -n 's/^recovery snapshot: \([^ ]*\).*/\1/p' "$memory_log" | tail -1
      )"
      [ -f "$memory_recovery" ]
      ;;
  esac
done

IFS=$'\t' read -r tail_state tail_log < <(
  start_rotation old-tail tail 'continue retired session old-tail' \
    "" "" "" "" "" "" $'{"type":not-json}\n'
)
printf '%s\n' '{"type":"assistant.turn_end","data":{}}' >>"$tail_state/events.jsonl"
wait_for_result "$tail_log"
grep -Fq 'seeded through tmux process replacement' "$tail_log"

IFS=$'\t' read -r startup_state startup_log < <(
  start_rotation old-startup startup 'continue retired session old-startup' \
    "" "" "" "" "" "" "" 23
)
printf '%s\n' '{"type":"assistant.turn_end","data":{}}' >>"$startup_state/events.jsonl"
wait_for_result "$startup_log"
grep -Fq 'replacement launcher exited with status 23 before seed verification' "$startup_log"
grep -Fq 'synthetic startup failure' "$startup_log"

IFS=$'\t' read -r success_state success_log < <(
  start_rotation old-success success
)
grep -Fq 'rotation requested' "$ROOT/success.out"
printf '%s\n' '{"type":"assistant.turn_end","data":{}}' >>"$success_state/events.jsonl"
wait_for_result "$success_log"
grep -Fq 'transport: tmux process replacement from pane %test' "$success_log"
grep -Fq 'seeded through tmux process replacement' "$success_log"
grep -Fq -- '-d -t %test' "$ROOT/success-tmux.calls"
grep -Fq -- '-e -t %test' "$ROOT/success-tmux.calls"
success_new="$(sed -n 's/^replacement session: //p' "$success_log" | tail -1)"
grep -Fq 'continue retired session old-success' \
  "$ROOT/home/.copilot/session-state/$success_new/events.jsonl"
! find "$ROOT/tmp" -maxdepth 1 -name 'copilot-rotate-recovery-old-success.*' |
  grep -q .

export MOCK_PS_COMMAND="$ROOT/bin/copilot --mode autopilot --remote --yolo --new-session-id old-autopilot-mode"
IFS=$'\t' read -r mode_state mode_log < <(
  start_rotation old-autopilot-mode autopilot-mode \
    'continue retired session old-autopilot-mode' "" "" "" "" "" autopilot
)
unset MOCK_PS_COMMAND
printf '%s\n' '{"type":"assistant.turn_end","data":{}}' >>"$mode_state/events.jsonl"
wait_for_result "$mode_log"
grep -Fq 'seeded through tmux process replacement' "$mode_log"
mode_new="$(sed -n 's/^replacement session: //p' "$mode_log" | tail -1)"
grep -Fq '"agentMode":"autopilot"' \
  "$ROOT/home/.copilot/session-state/$mode_new/events.jsonl"

export MOCK_PS_COMMAND="$ROOT/bin/copilot --no-remote --yolo --new-session-id old-no-remote"
IFS=$'\t' read -r no_remote_state no_remote_log < <(
  start_rotation old-no-remote no-remote \
    'continue retired session old-no-remote'
)
unset MOCK_PS_COMMAND
printf '%s\n' '{"type":"assistant.turn_end","data":{}}' \
  >>"$no_remote_state/events.jsonl"
wait_for_result "$no_remote_log"
grep -Fq 'seeded through tmux process replacement' "$no_remote_log"

export MOCK_PS_COMMAND="$ROOT/bin/copilot --yolo --prefer-version 1.0.126 --session-id old-prefer-version"
IFS=$'\t' read -r prefer_state prefer_log < <(
  start_rotation old-prefer-version prefer-version \
    'continue retired session old-prefer-version'
)
unset MOCK_PS_COMMAND
printf '%s\n' '{"type":"assistant.turn_end","data":{}}' \
  >>"$prefer_state/events.jsonl"
wait_for_result "$prefer_log"
grep -Fq 'seeded through tmux process replacement' "$prefer_log"
prefer_new="$(sed -n 's/^replacement session: //p' "$prefer_log" | tail -1)"
grep -Fq '"preferVersion":"1.0.126"' \
  "$ROOT/home/.copilot/session-state/$prefer_new/events.jsonl"

IFS=$'\t' read -r cancel_state cancel_log < <(
  start_rotation old-cancel cancel
)
printf '%s\n' \
  '{"type":"assistant.turn_end","data":{}}' \
  '{"type":"user.message","data":{"content":"new work","delivery":"idle"}}' \
  >>"$cancel_state/events.jsonl"
wait_for_result "$cancel_log"
grep -Fq 'rotation cancelled because new user activity arrived' "$cancel_log"
cancel_recovery="$(
  sed -n 's/^recovery snapshot: \([^ ]*\).*/\1/p' "$cancel_log" | tail -1
)"
[ -f "$cancel_recovery" ]

nudge='{"type":"user.message","data":{"content":"","source":"autopilot","isAutopilotContinuation":true,"delivery":"idle"}}'

IFS=$'\t' read -r nudge_state nudge_log < <(
  start_rotation old-nudge nudge
)
printf '%s\n' '{"type":"assistant.turn_end","data":{}}' "$nudge" \
  >>"$nudge_state/events.jsonl"
/bin/sleep 0.6
! grep -q 'RESULT:' "$nudge_log"
printf '%s\n' '{"type":"assistant.turn_end","data":{}}' \
  >>"$nudge_state/events.jsonl"
wait_for_result "$nudge_log"
grep -Fq 'seeded through tmux process replacement' "$nudge_log"

IFS=$'\t' read -r nudge_cancel_state nudge_cancel_log < <(
  start_rotation old-nudge-cancel nudge-cancel
)
printf '%s\n' '{"type":"assistant.turn_end","data":{}}' "$nudge" \
  '{"type":"user.message","data":{"content":"new work","delivery":"idle"}}' \
  >>"$nudge_cancel_state/events.jsonl"
wait_for_result "$nudge_cancel_log"
grep -Fq 'rotation cancelled because new user activity arrived' "$nudge_cancel_log"

boundary_nudge_state="$ROOT/home/.copilot/session-state/old-boundary-nudge"
export MOCK_TMUX_BOUNDARY_EVENTS="$boundary_nudge_state/events.jsonl"
export MOCK_TMUX_BOUNDARY_LINE="$nudge"
IFS=$'\t' read -r boundary_nudge_state boundary_nudge_log < <(
  start_rotation old-boundary-nudge boundary-nudge
)
unset MOCK_TMUX_BOUNDARY_EVENTS MOCK_TMUX_BOUNDARY_LINE
printf '%s\n' '{"type":"assistant.turn_end","data":{}}' \
  >>"$boundary_nudge_state/events.jsonl"
/bin/sleep 0.6
! grep -q 'RESULT:' "$boundary_nudge_log"
[ "$(sed -n 1,2p "$ROOT/boundary-nudge-tmux.calls")" = $'-d -t %test\n-e -t %test' ]
[ ! -e "$boundary_nudge_state/rotation.barrier" ]
printf '%s\n' '{"type":"assistant.turn_end","data":{}}' \
  >>"$boundary_nudge_state/events.jsonl"
wait_for_result "$boundary_nudge_log"
grep -Fq 'seeded through tmux process replacement' "$boundary_nudge_log"
[ "$(grep -c -- '-d -t %test' "$ROOT/boundary-nudge-tmux.calls")" = 2 ]

export MOCK_TMUX_RACE_LINE="$nudge" MOCK_NEW_SESSION_AUTOPILOT_NUDGE=yes
nudge_race_state="$ROOT/home/.copilot/session-state/old-nudge-race"
IFS=$'\t' read -r nudge_race_state nudge_race_log < <(
  start_rotation old-nudge-race nudge-race \
    'continue retired session old-nudge-race' "$nudge_race_state/events.jsonl"
)
unset MOCK_TMUX_RACE_LINE MOCK_NEW_SESSION_AUTOPILOT_NUDGE
printf '%s\n' '{"type":"assistant.turn_end","data":{}}' \
  >>"$nudge_race_state/events.jsonl"
wait_for_result "$nudge_race_log"
grep -Fq 'seeded through tmux process replacement' "$nudge_race_log"
grep -Fq '"source":"autopilot"' "$nudge_race_state/events.jsonl"
nudge_race_new="$(sed -n 's/^replacement session: //p' "$nudge_race_log" | tail -1)"
grep -Fq '"source":"autopilot"' \
  "$ROOT/home/.copilot/session-state/$nudge_race_new/events.jsonl"

IFS=$'\t' read -r setup_state setup_log < <(
  start_rotation old-setup-activity setup-activity \
    'continue retired session old-setup-activity' "" "" "yes"
)
wait_for_result "$setup_log"
grep -Fq 'rotation cancelled because new user activity arrived' "$setup_log"
setup_recovery="$(
  sed -n 's/^recovery snapshot: \([^ ]*\).*/\1/p' "$setup_log" | tail -1
)"
[ -f "$setup_recovery" ]

IFS=$'\t' read -r inbox_state inbox_log < <(
  start_rotation old-inbox-activity inbox-activity \
    'continue retired session old-inbox-activity' "" "" "" "yes"
)
printf '%s\n' '{"type":"assistant.turn_end","data":{}}' \
  >>"$inbox_state/events.jsonl"
wait_for_result "$inbox_log"
grep -Fq 'session-control work is in flight' "$inbox_log"
inbox_recovery="$(
  sed -n 's/^recovery snapshot: \([^ ]*\).*/\1/p' "$inbox_log" | tail -1
)"
[ -f "$inbox_recovery" ]
[ ! -e "$inbox_state/rotation.barrier" ]

marker_root="$ROOT/marker-selected-control"
legacy_root_name="session""-inbox"
mkdir -p "$ROOT/home/.copilot/$legacy_root_name"
IFS=$'\t' read -r marker_state marker_log < <(
  start_rotation old-marker-root marker-root \
    'continue retired session old-marker-root' "" "" "" "yes" "$marker_root"
)
printf '%s\n' '{"type":"assistant.turn_end","data":{}}' \
  >>"$marker_state/events.jsonl"
wait_for_result "$marker_log"
grep -Fq 'session-control work is in flight' "$marker_log"
[ -f "$marker_root/processing/inflight-old-marker-root.json" ]
[ ! -e "$marker_state/rotation.barrier" ]

concurrent_state="$ROOT/home/.copilot/session-state/old-concurrent"
IFS=$'\t' read -r concurrent_state concurrent_log < <(
  start_rotation old-concurrent concurrent-first
)
concurrent_input="$ROOT/concurrent-second-input.txt"
printf 'continue old-concurrent again' >"$concurrent_input"
if HOME="$ROOT/home" TMPDIR="$ROOT/tmp" PATH="$ROOT/bin:$PATH" \
  ROTATE_STATE_ROOT="$ROOT/home/.copilot/session-state" \
  ROTATE_LOG="$ROOT/concurrent-second.log" ROTATE_TMUX_BIN="$ROOT/bin/tmux" \
  MOCK_TMUX_CWD="$ROOT" MOCK_TMUX_PID_FILE="$ROOT/concurrent-second-helper.pid" \
  TMUX_PANE="%test" \
  "$SCRIPT" old-concurrent "$concurrent_input" --consume-prompt \
  >"$ROOT/concurrent-second.out" 2>&1; then
  exit 1
fi
grep -Fq 'another rotation is pending or the detached verifier could not acquire its lock' \
  "$ROOT/concurrent-second.out"
[ -f "$concurrent_input" ]
printf '%s\n' '{"type":"assistant.turn_end","data":{}}' \
  >>"$concurrent_state/events.jsonl"
wait_for_result "$concurrent_log"
[ -f "$concurrent_state/rotation.lock" ]

stale_state="$ROOT/home/.copilot/session-state/old-stale"
mkdir -p "$stale_state"
printf '%s\n' 'stale lock file without a live kernel lock' \
  >"$stale_state/rotation.lock"
IFS=$'\t' read -r stale_state stale_log < <(
  start_rotation old-stale stale
)
printf '%s\n' '{"type":"assistant.turn_end","data":{}}' \
  >>"$stale_state/events.jsonl"
wait_for_result "$stale_log"
grep -Fq 'seeded through tmux process replacement' "$stale_log"
[ -f "$stale_state/rotation.barrier" ]

IFS=$'\t' read -r malformed_state malformed_log < <(
  start_rotation old-malformed malformed
)
printf '%s\n' '{"type":not-json}' >>"$malformed_state/events.jsonl"
wait_for_result "$malformed_log"
grep -Fq 'rotation verifier failed unexpectedly' "$malformed_log"
malformed_recovery="$(
  sed -n 's/^recovery snapshot: \([^ ]*\).*/\1/p' "$malformed_log" | tail -1
)"
[ -f "$malformed_recovery" ]
[ -f "$malformed_state/rotation.lock" ]

race_state="$ROOT/home/.copilot/session-state/old-race"
IFS=$'\t' read -r race_state race_log < <(
  start_rotation old-race race 'continue retired session old-race' "$race_state/events.jsonl"
)
printf '%s\n' '{"type":"assistant.turn_end","data":{}}' >>"$race_state/events.jsonl"
wait_for_result "$race_log"
grep -Fq 'new user activity was recorded in the retired session' "$race_log"
race_recovery="$(
  sed -n 's/^recovery snapshot: \([^ ]*\).*/\1/p' "$race_log" | tail -1
)"
[ -f "$race_recovery" ]

IFS=$'\t' read -r new_race_state new_race_log < <(
  start_rotation old-new-race new-race \
    'continue retired session old-new-race' "" "yes"
)
printf '%s\n' '{"type":"assistant.turn_end","data":{}}' \
  >>"$new_race_state/events.jsonl"
wait_for_result "$new_race_log"
grep -Fq 'seed or boundary activity was not exact' "$new_race_log"
new_race_recovery="$(
  sed -n 's/^recovery snapshot: \([^ ]*\).*/\1/p' "$new_race_log" | tail -1
)"
[ -f "$new_race_recovery" ]

invalid_state="$ROOT/home/.copilot/session-state/old-invalid"
invalid_input="$ROOT/invalid-input.txt"
mkdir -p "$invalid_state"
printf '%s\n' '{"type":"assistant.turn_start","data":{}}' >"$invalid_state/events.jsonl"
touch "$invalid_state/inuse.$$.lock"
printf 'wrong session' >"$invalid_input"
if HOME="$ROOT/home" PATH="$ROOT/bin:$PATH" ROTATE_TMUX_BIN="$ROOT/bin/tmux" \
  ROTATE_STATE_ROOT="$ROOT/home/.copilot/session-state" \
  MOCK_TMUX_CWD="$ROOT" TMUX_PANE="%test" \
  "$SCRIPT" old-invalid "$invalid_input" --consume-prompt \
  >"$ROOT/invalid.out" 2>&1; then
  exit 1
fi
grep -Fq 'prompt does not name expected session old-invalid' "$ROOT/invalid.out"
[ -f "$invalid_input" ]

unsupported_input="$ROOT/unsupported-input.txt"
mkdir -p "$ROOT/home/.copilot/session-state/old-unsupported"
printf 'continue old-unsupported' >"$unsupported_input"
if HOME="$ROOT/home" ROTATE_STATE_ROOT="$ROOT/home/.copilot/session-state" \
  TMUX_PANE= "$SCRIPT" old-unsupported "$unsupported_input" \
  >"$ROOT/unsupported.out" 2>&1; then
  exit 1
fi
grep -Fq 'automated rotation requires the current Copilot session to run in tmux' \
  "$ROOT/unsupported.out"
[ -f "$unsupported_input" ]

log_input="$ROOT/log-input.txt"
log_state="$ROOT/home/.copilot/session-state/old-log"
mkdir -p "$log_state"
printf '%s\n' '{"type":"assistant.turn_start","data":{}}' >"$log_state/events.jsonl"
touch "$log_state/inuse.$$.lock"
printf 'continue old-log' >"$log_input"
if HOME="$ROOT/home" PATH="$ROOT/bin:$PATH" ROTATE_TMUX_BIN="$ROOT/bin/tmux" \
  ROTATE_STATE_ROOT="$ROOT/home/.copilot/session-state" \
  ROTATE_LOG="$ROOT/missing/rotate.log" MOCK_TMUX_CWD="$ROOT" TMUX_PANE="%test" \
  "$SCRIPT" old-log "$log_input" --consume-prompt >"$ROOT/log.out" 2>&1; then
  exit 1
fi
grep -Fq 'could not open rotation log; original prompt retained' "$ROOT/log.out"
[ -f "$log_input" ]

export MOCK_PS_COMMAND="$ROOT/bin/copilot --remote --deny-tool shell --prefer-version=1.0;touch --model test-model --resume old-options -C /elsewhere --interactive=do -i the old task --after-prompt"
IFS=$'\t' read -r options_state options_log < <(
  start_rotation old-options options 'continue retired session old-options'
)
unset MOCK_PS_COMMAND
printf '%s\n' '{"type":"assistant.turn_end","data":{}}' >>"$options_state/events.jsonl"
wait_for_result "$options_log"
grep -Fq 'seeded through tmux process replacement' "$options_log"
options_new="$(sed -n 's/^replacement session: //p' "$options_log" | tail -1)"
options_argv="$(node -e '
  const fs = require("node:fs");
  const line = fs.readFileSync(process.argv[1], "utf8").trim().split("\n").pop();
  process.stdout.write(JSON.parse(line).data.argv.join("\n"));
' "$ROOT/home/.copilot/session-state/$options_new/events.jsonl")"
printf '%s\n' "$options_argv" | grep -Fxq -- '--prefer-version=1.0;touch'
printf '%s\n' "$options_argv" | grep -Fxq -- 'shell'
printf '%s\n' "$options_argv" | grep -Fxq -- 'test-model'
if printf '%s\n' "$options_argv" | grep -Eqx -- '--remote|--resume|old-options|/elsewhere|--interactive=do|-i|the|--after-prompt'; then
  echo "launcher kept an option it must drop" >&2
  exit 1
fi
if [ -e "$ROOT/touch" ] || [ -e touch ]; then
  echo "launcher executed a passed-through option value" >&2
  exit 1
fi

root_failure_input="$ROOT/root-failure-input.txt"
root_failure_state="$ROOT/home/.copilot/session-state/old-root-failure"
mkdir -p "$root_failure_state"
printf '%s\n' '{"type":"assistant.turn_start","data":{}}' \
  >"$root_failure_state/events.jsonl"
touch "$root_failure_state/inuse.$$.lock"
printf 'continue old-root-failure' >"$root_failure_input"
if HOME="$ROOT/home" PATH="$ROOT/bin:$PATH" ROTATE_TMUX_BIN="$ROOT/bin/tmux" \
  ROTATE_STATE_ROOT="$ROOT/home/.copilot/session-state" \
  COPILOT_SESSION_CONTROL_DIR="" MOCK_TMUX_CWD="$ROOT" TMUX_PANE="%test" \
  TMPDIR="$ROOT/tmp" \
  "$SCRIPT" old-root-failure "$root_failure_input" --consume-prompt \
  >"$ROOT/root-failure.out" 2>&1; then
  exit 1
fi
grep -Fq 'session-control storage root could not be resolved' \
  "$ROOT/root-failure.out"
find "$ROOT/tmp" -maxdepth 1 -name 'copilot-rotate-recovery-old-root-failure.*' \
  ! -name '*.launch.sh' | grep -q .
! find "$ROOT/tmp" -maxdepth 1 \
  -name 'copilot-rotate-recovery-old-root-failure.*.launch.sh' | grep -q .

! grep -Eq 'send-keys|capture-pane|paste-buffer|load-buffer' "$SCRIPT" "$HELPER"
echo "rotate-session tests: pass"
