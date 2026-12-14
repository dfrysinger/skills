#!/usr/bin/env bash
# Replace the current tmux pane's Copilot session with one fresh seeded session.
#
#   rotate.sh <old-session-id> <prompt-file> [--consume-prompt] [--mode autopilot]

set -uo pipefail
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HELPER="$SCRIPT_DIR/rotate-after-turn.sh"
STORAGE_ROOT_CLI="$SCRIPT_DIR/../../../extensions/session-control/storage-root.mjs"
USAGE="usage: rotate.sh <old-session-id> <prompt-file> [--consume-prompt] [--mode autopilot]"
OLD="${1:?$USAGE}"
PROMPT_FILE="${2:?$USAGE}"
shift 2
CONSUME_PROMPT=""
AGENT_MODE=""
STATE="${ROTATE_STATE_ROOT:-$HOME/.copilot/session-state}"
LOG="${ROTATE_LOG:-/tmp/rotate-session-$OLD.log}"
TMP_ROOT="${TMPDIR:-/tmp}"
TMUX_BIN="${ROTATE_TMUX_BIN:-$(command -v tmux 2>/dev/null || true)}"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --consume-prompt)
      [ -z "$CONSUME_PROMPT" ] || { echo "rotate.sh: $USAGE" >&2; exit 1; }
      CONSUME_PROMPT="$1"
      shift
      ;;
    --mode)
      [ "${2:-}" = "autopilot" ] && [ -z "$AGENT_MODE" ] || {
        echo "rotate.sh: $USAGE" >&2
        exit 1
      }
      AGENT_MODE="$2"
      shift 2
      ;;
    *)
      echo "rotate.sh: $USAGE" >&2
      exit 1
      ;;
  esac
done

[ -n "${TMUX_PANE:-}" ] && [ -x "$TMUX_BIN" ] || {
  echo "rotate.sh: automated rotation requires the current Copilot session to run in tmux" >&2
  exit 1
}
[ -x "$HELPER" ] || {
  echo "rotate.sh: detached rotation helper is unavailable" >&2
  exit 1
}
[ -s "$PROMPT_FILE" ] || {
  echo "rotate.sh: prompt file is empty" >&2
  exit 1
}
[ -d "$STATE/$OLD" ] && [ -r "$STATE/$OLD/events.jsonl" ] || {
  echo "rotate.sh: no readable session $OLD" >&2
  exit 1
}

PROMPT="$(cat -- "$PROMPT_FILE")" || {
  echo "rotate.sh: could not read prompt file $PROMPT_FILE" >&2
  exit 1
}
case "$PROMPT" in
  *"$OLD"*) ;;
  *)
    echo "rotate.sh: prompt does not name expected session $OLD" >&2
    exit 1
    ;;
esac

HOST_PID=""
ancestor="$PPID"
while [ "$ancestor" -gt 1 ]; do
  if [ -e "$STATE/$OLD/inuse.$ancestor.lock" ]; then
    HOST_PID="$ancestor"
    break
  fi
  ancestor="$(ps -o ppid= -p "$ancestor" 2>/dev/null | tr -d '[:space:]')"
  [ -n "$ancestor" ] || break
done
[ -n "$HOST_PID" ] || {
  echo "rotate.sh: current process does not belong to session $OLD" >&2
  exit 1
}

EVENT_OFFSET="$(
  /usr/bin/perl -MJSON::PP -MFcntl=SEEK_END,SEEK_SET -e '
    use strict;
    use warnings;
    open my $fh, "<", $ARGV[0] or exit 2;
    binmode $fh;
    seek($fh, 0, SEEK_END) or exit 2;
    my $position = tell($fh);
    my $buffer = "";
    my $first = 1;
    while ($position > 0) {
      my $size = $position < 65536 ? $position : 65536;
      $position -= $size;
      seek($fh, $position, SEEK_SET) or exit 2;
      read($fh, my $chunk, $size) == $size or exit 2;
      $buffer = $chunk . $buffer;
      if ($first) {
        my $last = rindex($buffer, "\n");
        next if $last < 0;
        substr($buffer, $last + 1) = "";
        $first = 0;
      }
      while (length($buffer)) {
        my $end = length($buffer);
        my $previous = $end > 1 ? rindex($buffer, "\n", $end - 2) : -1;
        last if $previous < 0 && $position > 0;
        my $start = $previous + 1;
        my $line = substr($buffer, $start, $end - $start - 1);
        my $event = eval { decode_json($line) };
        exit 3 unless $event && ref($event) eq "HASH";
        substr($buffer, $start) = "";
        next if defined $event->{agentId};
        if (($event->{type} // "") eq "assistant.turn_start") {
          print $position + $end;
          exit 0;
        }
      }
    }
    exit 4;
  ' "$STATE/$OLD/events.jsonl"
)" || {
  echo "rotate.sh: could not find the current assistant turn boundary" >&2
  exit 1
}

PANE_NAME="$("$TMUX_BIN" display-message -p -t "$TMUX_PANE" '#{session_name}')"
PANE_CWD="$("$TMUX_BIN" display-message -p -t "$TMUX_PANE" '#{pane_current_path}')"
[ -n "$PANE_NAME" ] && [ -d "$PANE_CWD" ] || {
  echo "rotate.sh: could not resolve the current tmux pane" >&2
  exit 1
}

COPILOT_BIN="$(command -v copilot 2>/dev/null || true)"
[ -x "$COPILOT_BIN" ] || {
  echo "rotate.sh: copilot executable is unavailable" >&2
  exit 1
}

HOST_COMMAND="$(ps -ww -o command= -p "$HOST_PID" 2>/dev/null || true)"
HOST_OPTIONS="${HOST_COMMAND%% --interactive *}"
HOST_OPTIONS="${HOST_OPTIONS%% -i *}"
PERMISSION_FLAG=""
PREFER_VERSION=""
set_prefer_version() {
  case "$1" in
    [0-9]*)
      case "$1" in
        *[!0-9A-Za-z.-]*) ;;
        *) PREFER_VERSION="$1"; return 0 ;;
      esac
      ;;
  esac
  echo "rotate.sh: current Copilot launch has an invalid --prefer-version value: $1" >&2
  exit 1
}
set -f
set -- $HOST_OPTIONS
[ "$#" -gt 0 ] && shift
while [ "$#" -gt 0 ]; do
  case "$1" in
    --remote)
      shift
      ;;
    --no-remote)
      shift
      ;;
    --allow-all|--yolo)
      PERMISSION_FLAG="--allow-all"
      shift
      ;;
    --mode)
      [ "$#" -ge 2 ] || {
        echo "rotate.sh: current Copilot launch has an incomplete --mode option" >&2
        exit 1
      }
      case "$2" in
        interactive|plan|autopilot) shift 2 ;;
        *) echo "rotate.sh: current Copilot launch mode is invalid: $2" >&2; exit 1 ;;
      esac
      ;;
    --mode=interactive|--mode=plan|--mode=autopilot|--autopilot)
      shift
      ;;
    --prefer-version)
      [ "$#" -ge 2 ] || {
        echo "rotate.sh: current Copilot launch has an incomplete --prefer-version option" >&2
        exit 1
      }
      set_prefer_version "$2"
      shift 2
      ;;
    --prefer-version=*)
      set_prefer_version "${1#--prefer-version=}"
      shift
      ;;
    --session-id|--new-session-id|--name|-C)
      [ "$#" -ge 2 ] || {
        echo "rotate.sh: current Copilot launch has an incomplete $1 option" >&2
        exit 1
      }
      shift 2
      ;;
    --session-id=*|--new-session-id=*|--name=*)
      shift
      ;;
    *)
      echo "rotate.sh: current Copilot launch option cannot be preserved safely: $1" >&2
      exit 1
      ;;
  esac
done
set +f

NEW="$(uuidgen 2>/dev/null | tr '[:upper:]' '[:lower:]')" || {
  echo "rotate.sh: could not allocate a replacement session ID" >&2
  exit 1
}
case "$NEW" in
  ????????-????-????-????-????????????) ;;
  *)
    echo "rotate.sh: generated replacement session ID is invalid" >&2
    exit 1
    ;;
esac

TMP_ROOT="${TMP_ROOT%/}"
[ -n "$TMP_ROOT" ] || TMP_ROOT=/
RECOVERY_FILE="$(mktemp "$TMP_ROOT/copilot-rotate-recovery-$OLD.XXXXXX")" || {
  echo "rotate.sh: could not create private prompt snapshot" >&2
  exit 1
}
if ! printf '%s' "$PROMPT" >"$RECOVERY_FILE"; then
  rm -f -- "$RECOVERY_FILE"
  echo "rotate.sh: could not write private prompt snapshot" >&2
  exit 1
fi

if ! exec 3>>"$LOG"; then
  rm -f -- "$RECOVERY_FILE"
  echo "rotate.sh: could not open rotation log; original prompt retained at $PROMPT_FILE" >&2
  exit 1
fi
printf '%s\n' \
  "=== rotate $OLD at $(date -Iseconds) ===" \
  "recovery snapshot: $RECOVERY_FILE (removed after replacement session and seed verification)" \
  "transport: tmux process replacement from pane $TMUX_PANE" \
  "replacement session: $NEW" >&3 || {
  exec 3>&-
  rm -f -- "$RECOVERY_FILE"
  echo "rotate.sh: could not write rotation log; original prompt retained at $PROMPT_FILE" >&2
  exit 1
}

LAUNCHER="$RECOVERY_FILE.launch.sh"
LAUNCH_EXIT="$RECOVERY_FILE.launch-exit"
{
  printf '%s\n' '#!/usr/bin/env bash' 'set -euo pipefail'
  printf 'export PATH=%q\n' "$PATH"
  printf 'trap '\''status=$?; printf "%%s\\n" "$status" > %q'\'' EXIT\n' "$LAUNCH_EXIT"
  printf 'prompt=$(cat -- %q)\n' "$RECOVERY_FILE"
  printf '%q' "$COPILOT_BIN"
  [ -z "$PREFER_VERSION" ] || printf ' --prefer-version %q' "$PREFER_VERSION"
  printf ' --new-session-id=%q --name=%q' "$NEW" "$PANE_NAME"
  [ -z "$PERMISSION_FLAG" ] || printf ' %q' "$PERMISSION_FLAG"
  [ -z "$AGENT_MODE" ] || printf ' --mode %q' "$AGENT_MODE"
  printf ' -C %q --interactive "$prompt" 2> >(tee -a %q >&2)\n' "$PANE_CWD" "$LOG"
} >"$LAUNCHER" || {
  exec 3>&-
  rm -f -- "$RECOVERY_FILE" "$LAUNCHER"
  echo "rotate.sh: could not write replacement launcher; original prompt retained at $PROMPT_FILE" >&2
  exit 1
}
chmod 700 "$LAUNCHER"

HELPER_SESSION="rotate-$(printf '%s' "$NEW" | cut -c1-8)"
LOCK_FILE="$STATE/$OLD/rotation.lock"
LOCK_READY="$RECOVERY_FILE.helper-ready"
ROOT_MARKER="$STATE/$OLD/session-control-root.json"
if [[ -r "$ROOT_MARKER" ]]; then
  CONTROL_ROOT="$(
    node -e '
      const fs = require("node:fs");
      const path = require("node:path");
      const value = JSON.parse(fs.readFileSync(process.argv[1], "utf8")).root;
      if (typeof value !== "string" || !path.isAbsolute(value)) process.exit(1);
      process.stdout.write(value);
    ' "$ROOT_MARKER"
  )" || CONTROL_ROOT=""
else
  CONTROL_ROOT="$(node "$STORAGE_ROOT_CLI")" || CONTROL_ROOT=""
fi
if [[ -z "$CONTROL_ROOT" || "$CONTROL_ROOT" != /* ]]; then
  exec 3>&-
  rm -f -- "$LAUNCHER"
  echo "rotate.sh: session-control storage root could not be resolved; recovery copy preserved at $RECOVERY_FILE" >&2
  exit 1
fi
printf -v HELPER_COMMAND '%q ' \
  /usr/bin/lockf -k -t 0 "$LOCK_FILE" \
  "$HELPER" "$STATE/$OLD/events.jsonl" "$EVENT_OFFSET" "$OLD" "$NEW" \
  "$TMUX_PANE" "$PANE_CWD" "$RECOVERY_FILE" "$LAUNCHER" "$LOG" \
  "$TMUX_BIN" "$STATE" "$LOCK_READY" "$CONTROL_ROOT"

if ! "$TMUX_BIN" new-session -d -s "$HELPER_SESSION" "$HELPER_COMMAND"; then
  exec 3>&-
  rm -f -- "$LAUNCHER"
  echo "rotate.sh: could not start detached verifier; recovery copy preserved at $RECOVERY_FILE" >&2
  exit 1
fi

helper_ready=false
for _ in $(seq 1 40); do
  if [ -f "$LOCK_READY" ]; then
    helper_ready=true
    break
  fi
  sleep 0.05
done
[ "$helper_ready" = true ] || {
  "$TMUX_BIN" kill-session -t "$HELPER_SESSION" 2>/dev/null || true
  exec 3>&-
  rm -f -- "$LAUNCHER"
  echo "rotate.sh: another rotation is pending or the detached verifier could not acquire its lock; recovery copy preserved at $RECOVERY_FILE" >&2
  exit 1
}
: >"$LOCK_READY.ack" || {
  "$TMUX_BIN" kill-session -t "$HELPER_SESSION" 2>/dev/null || true
  exec 3>&-
  rm -f -- "$LAUNCHER"
  echo "rotate.sh: could not acknowledge the detached verifier; recovery copy preserved at $RECOVERY_FILE" >&2
  exit 1
}

if [ "$CONSUME_PROMPT" = "--consume-prompt" ] && ! rm -f -- "$PROMPT_FILE"; then
  "$TMUX_BIN" kill-session -t "$HELPER_SESSION" 2>/dev/null || true
  echo "RESULT: prompt consumption failed; recovery copy preserved at $RECOVERY_FILE" >&3
  exec 3>&-
  rm -f -- "$LAUNCHER"
  echo "rotate.sh: could not remove consumed prompt; recovery copy preserved at $RECOVERY_FILE" >&2
  exit 1
fi

printf 'detached verifier: %s\n' "$HELPER_SESSION" >&3
exec 3>&-
echo "rotation requested; result will be written to $LOG"
