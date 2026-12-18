#!/usr/bin/env node

// Antigravity CLI Stop hook for `unattended-run` goals.
//
// Reads the Stop hook JSON payload from stdin. When an active unattended goal
// exists for this conversation and the agent is about to go fully idle after a
// normal turn (NO_TOOL_CALL), blocks termination and asks the agent to continue
// until it marks the goal complete or pauses for a human-only gate.
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_MAX_CONTINUATIONS,
  candidateGoalStatePaths,
  readGoalState,
  writeGoalState,
} from "./agy-goal.mjs";

const STDIN_TIMEOUT_MS = 1_000;
const GOAL_CLI_PATH = fileURLToPath(new URL("./agy-goal.mjs", import.meta.url));

export async function evaluateStopHook(payload, { env = process.env, now = new Date() } = {}) {
  const input = payload && typeof payload === "object" ? payload : {};
  const terminationReason = input.terminationReason;
  if (terminationReason && terminationReason !== "NO_TOOL_CALL") {
    return {};
  }
  // When background tasks, subagents, or scheduled timers are active, allow the
  // turn to end so Antigravity's reactive wakeup can fire cleanly.
  if (input.fullyIdle === false) {
    return {};
  }

  const candidates = candidateGoalStatePaths({
    artifactDirectoryPath: input.artifactDirectoryPath,
    conversationId: input.conversationId,
    cwd: input.cwd,
    env,
  });

  let statePath = null;
  let state = null;
  for (const candidate of candidates) {
    try {
      const loaded = await readGoalState(candidate);
      if (loaded) {
        statePath = candidate;
        state = loaded;
        break;
      }
    } catch {
      // Malformed state fails open so a broken file never traps a session.
      return {};
    }
  }

  if (!state || state.status !== "active" || typeof state.objective !== "string" || !state.objective.trim()) {
    return {};
  }

  const maxContinuations =
    Number.isInteger(state.maxContinuations) && state.maxContinuations > 0
      ? state.maxContinuations
      : DEFAULT_MAX_CONTINUATIONS;
  const currentCount = Number.isInteger(state.continuations) && state.continuations >= 0
    ? state.continuations
    : 0;

  if (currentCount >= maxContinuations) {
    await writeGoalState(statePath, {
      ...state,
      status: "paused",
      pauseReason: "max_continuations_reached",
      updatedAt: now.toISOString(),
    });
    return {};
  }

  const nextCount = currentCount + 1;
  await writeGoalState(statePath, {
    ...state,
    continuations: nextCount,
    updatedAt: now.toISOString(),
  });

  const planLine = state.planPath ? ` Plan: ${state.planPath}.` : "";
  return {
    decision: "continue",
    reason:
      `Unattended goal is still active (${nextCount}/${maxContinuations}): ${state.objective}.${planLine} ` +
      `Continue executing the next ready authorized step. ` +
      `When all completion checks are verified, run: node "${GOAL_CLI_PATH}" complete. ` +
      `If genuinely waiting on a human-only gate, run: node "${GOAL_CLI_PATH}" pause --reason "<gate>".`,
  };
}

function readStdin() {
  return new Promise((resolveStdin) => {
    let buffer = "";
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolveStdin(buffer);
    };
    const timer = setTimeout(finish, STDIN_TIMEOUT_MS);
    timer.unref();
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      buffer += chunk;
    });
    process.stdin.on("end", finish);
    process.stdin.on("error", finish);
    process.stdin.on("close", finish);
    process.stdin.resume();
  });
}

async function main() {
  let output = {};
  try {
    const raw = (await readStdin()).trim();
    const payload = raw ? JSON.parse(raw) : {};
    output = await evaluateStopHook(payload);
  } catch {
    // Hooks always fail open to avoid trapping the session.
    output = {};
  }
  process.stdout.write(`${JSON.stringify(output)}\n`);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) await main();
