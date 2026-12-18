#!/usr/bin/env node

// Durable unattended-run goal manager for Google Antigravity CLI (`agy`).
//
// Persists the active unattended goal in the conversation's brain scratch
// directory (writable inside agy's standard sandbox) so the plugin's
// `unattended-goal` Stop hook prevents premature termination until the goal
// is explicitly marked complete or paused for a human-only gate.
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_MAX_CONTINUATIONS = 25;
const FORBIDDEN_PATTERNS = [
  { regex: /<(?:SLOT|OBJECTIVE|PLAN_PATH)>/i, reason: "contains an unfilled placeholder" },
  {
    regex: /(?:^|\s)\/(?:allow-all|autopilot|goal|compact|new)(?:\s|$)/i,
    reason: "contains a slash command directive",
  },
  {
    regex: /--dangerously-skip-permissions|--permission-mode\s+bypassPermissions/i,
    reason: "contains a permission-escalation flag",
  },
];

export function validateObjective(raw) {
  if (typeof raw !== "string") {
    throw new Error("objective must be a non-empty string");
  }
  const objective = raw.replace(/\r\n/g, "\n").trim();
  if (!objective) {
    throw new Error("objective must be a non-empty string");
  }
  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.regex.test(objective)) {
      throw new Error(`objective rejected: ${rule.reason}`);
    }
  }
  return objective;
}

function sanitizeConversationId(value) {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || !/^[A-Za-z0-9._-]{1,128}$/.test(trimmed)) return undefined;
  return trimmed;
}

export function fallbackStateRoot(env = process.env) {
  const base = env.XDG_STATE_HOME || join(env.HOME || homedir(), ".local", "state");
  return join(base, "dfrysinger-skills", "agy-goals");
}

export function resolveGoalStatePath({
  stateFile,
  artifactDirectoryPath,
  conversationId,
  cwd,
  env = process.env,
} = {}) {
  if (stateFile) return resolve(stateFile);
  if (artifactDirectoryPath) {
    return join(artifactDirectoryPath, "scratch", "unattended-goal.json");
  }
  const resolvedId = sanitizeConversationId(conversationId ?? env.ANTIGRAVITY_CONVERSATION_ID);
  const appDataDir = env.ANTIGRAVITY_APP_DATA_DIR;
  if (resolvedId && appDataDir) {
    return join(appDataDir, "brain", resolvedId, "scratch", "unattended-goal.json");
  }
  if (resolvedId) {
    return join(fallbackStateRoot(env), `${resolvedId}.json`);
  }
  const key = createHash("sha256")
    .update(resolve(cwd ?? process.cwd()), "utf8")
    .digest("hex")
    .slice(0, 24);
  return join(fallbackStateRoot(env), `cwd-${key}.json`);
}

export function candidateGoalStatePaths({
  stateFile,
  artifactDirectoryPath,
  conversationId,
  cwd,
  env = process.env,
} = {}) {
  if (stateFile) return [resolve(stateFile)];
  const paths = [];
  const pushUnique = (candidate) => {
    if (candidate && !paths.includes(candidate)) paths.push(candidate);
  };
  if (artifactDirectoryPath) {
    pushUnique(join(artifactDirectoryPath, "scratch", "unattended-goal.json"));
  }
  const resolvedId = sanitizeConversationId(conversationId ?? env.ANTIGRAVITY_CONVERSATION_ID);
  if (resolvedId && env.ANTIGRAVITY_APP_DATA_DIR) {
    pushUnique(join(env.ANTIGRAVITY_APP_DATA_DIR, "brain", resolvedId, "scratch", "unattended-goal.json"));
  }
  if (resolvedId) {
    pushUnique(join(fallbackStateRoot(env), `${resolvedId}.json`));
  }
  if (cwd) {
    const key = createHash("sha256").update(resolve(cwd), "utf8").digest("hex").slice(0, 24);
    pushUnique(join(fallbackStateRoot(env), `cwd-${key}.json`));
  }
  return paths;
}

export async function writeGoalState(filePath, state) {
  await mkdir(dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp.${process.pid}.${randomBytes(4).toString("hex")}`;
  await writeFile(tempPath, `${JSON.stringify(state, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  await rename(tempPath, filePath);
  return filePath;
}

export async function readGoalState(filePath) {
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return parsed;
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

export async function setGoal({
  objective,
  planPath,
  maxContinuations = DEFAULT_MAX_CONTINUATIONS,
  conversationId,
  stateFile,
  artifactDirectoryPath,
  cwd,
  env = process.env,
  now = new Date(),
} = {}) {
  const validated = validateObjective(objective);
  const parsedMax = Number(maxContinuations);
  if (!Number.isInteger(parsedMax) || parsedMax < 1 || parsedMax > 500) {
    throw new Error("max-continuations must be an integer between 1 and 500");
  }
  const filePath = resolveGoalStatePath({
    stateFile,
    artifactDirectoryPath,
    conversationId,
    cwd,
    env,
  });
  const timestamp = now.toISOString();
  const state = {
    version: 1,
    conversationId: sanitizeConversationId(conversationId ?? env.ANTIGRAVITY_CONVERSATION_ID) ?? null,
    status: "active",
    objective: validated,
    planPath: planPath ? String(planPath).trim() : null,
    maxContinuations: parsedMax,
    continuations: 0,
    pauseReason: null,
    completionNote: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await writeGoalState(filePath, state);
  return { filePath, state };
}

export async function updateGoalStatus({
  status,
  reason,
  note,
  resetContinuations = false,
  conversationId,
  stateFile,
  artifactDirectoryPath,
  cwd,
  env = process.env,
  now = new Date(),
} = {}) {
  const filePath = resolveGoalStatePath({
    stateFile,
    artifactDirectoryPath,
    conversationId,
    cwd,
    env,
  });
  const current = await readGoalState(filePath);
  if (!current) {
    throw new Error(`no unattended goal found at ${filePath}`);
  }
  const updated = {
    ...current,
    status,
    updatedAt: now.toISOString(),
    ...(resetContinuations ? { continuations: 0 } : {}),
    ...(status === "paused" ? { pauseReason: reason ? String(reason).trim() : "paused" } : {}),
    ...(status === "active" ? { pauseReason: null } : {}),
    ...(status === "completed" ? { completionNote: note ? String(note).trim() : null } : {}),
  };
  await writeGoalState(filePath, updated);
  return { filePath, state: updated };
}

export async function clearGoal({
  conversationId,
  stateFile,
  artifactDirectoryPath,
  cwd,
  env = process.env,
} = {}) {
  const filePath = resolveGoalStatePath({
    stateFile,
    artifactDirectoryPath,
    conversationId,
    cwd,
    env,
  });
  await rm(filePath, { force: true });
  return { filePath };
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const options = {};
  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i];
    if (!token.startsWith("--")) {
      throw new Error(`unexpected positional argument: ${token}`);
    }
    const key = token.slice(2);
    const value = rest[i + 1];
    if (value === undefined) {
      throw new Error(`missing value for --${key}`);
    }
    options[key] = value;
    i += 1;
  }
  return { command, options };
}

function usage() {
  console.error(
    "usage: agy-goal.mjs <set|status|pause|resume|complete|clear> [options]\n" +
      "  set      --objective <text> [--plan <path>] [--max-continuations <N>]\n" +
      "  status   [--state-file <path>] [--conversation-id <id>]\n" +
      "  pause    [--reason <text>]\n" +
      "  resume\n" +
      "  complete [--note <text>]\n" +
      "  clear",
  );
}

async function main() {
  let parsed;
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`agy-goal: ${error.message}`);
    usage();
    process.exit(2);
  }
  const { command, options } = parsed;
  if (!command || command === "-h" || command === "--help") {
    usage();
    process.exit(command ? 0 : 2);
  }
  const target = {
    stateFile: options["state-file"],
    conversationId: options["conversation-id"],
  };
  try {
    if (command === "set") {
      const result = await setGoal({
        ...target,
        objective: options.objective,
        planPath: options.plan,
        maxContinuations: options["max-continuations"] ?? DEFAULT_MAX_CONTINUATIONS,
      });
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    if (command === "status") {
      const filePath = resolveGoalStatePath(target);
      const state = await readGoalState(filePath);
      if (!state) {
        console.log(JSON.stringify({ filePath, state: null }, null, 2));
        return;
      }
      console.log(JSON.stringify({ filePath, state }, null, 2));
      return;
    }
    if (command === "pause") {
      const result = await updateGoalStatus({
        ...target,
        status: "paused",
        reason: options.reason,
      });
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    if (command === "resume") {
      const result = await updateGoalStatus({
        ...target,
        status: "active",
        resetContinuations: true,
      });
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    if (command === "complete") {
      const result = await updateGoalStatus({
        ...target,
        status: "completed",
        note: options.note,
      });
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    if (command === "clear") {
      const result = await clearGoal(target);
      console.log(JSON.stringify({ cleared: true, ...result }, null, 2));
      return;
    }
    console.error(`agy-goal: unknown command: ${command}`);
    usage();
    process.exit(2);
  } catch (error) {
    console.error(`agy-goal: ${error.message}`);
    process.exit(1);
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) await main();
