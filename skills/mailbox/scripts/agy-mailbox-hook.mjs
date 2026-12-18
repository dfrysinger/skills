#!/usr/bin/env node

// Antigravity CLI (`agy`) lifecycle hook for named mailbox sessions and
// workspace-scoped conversation tracking.
//
// Registered in root `hooks.json` under `mailbox-bridge`:
//   SessionStart: node ./skills/mailbox/scripts/agy-mailbox-hook.mjs --event session-start
//   Stop:         node ./skills/mailbox/scripts/agy-mailbox-hook.mjs --event stop
//
// On SessionStart:
//   1. Records the workspace's latest conversationId (for deterministic per-workspace
//      resume by Agent Stack) when AGY_AGENT_STACK=1 or MAILBOX_SELF_ADDRESS is agy:*.
//   2. Spawns detached `agy-mailbox-watcher.mjs` with the Antigravity LS env
//      inherited (never passing secrets on argv) when MAILBOX_SELF_ADDRESS=agy:<name>.
//   3. Injects a concise systemMessage if local pending mail is already waiting.
//
// On Stop:
//   When idle after NO_TOOL_CALL (and not already continuing), surfaces any
//   pending mailbox envelopes so newly arrived mail is never stranded.
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, realpath, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  AGY_ENV,
  AGY_PROVIDER,
  AgyEnvironmentError,
  isMainModule,
  readAgyEnvironment,
} from "./agy-mailbox-adapter.mjs";
import { canonicalizeMailboxAddress, createConfiguredMailbox } from "./mailbox-core.mjs";

export const defaultWatcherPath = fileURLToPath(
  new URL("./agy-mailbox-watcher.mjs", import.meta.url),
);
const MAILBOX_CLI_PATH = fileURLToPath(new URL("./mailbox.mjs", import.meta.url));
const STDIN_TIMEOUT_MS = 1_000;

export function agySessionStateDir(env = process.env) {
  const base = env.XDG_STATE_HOME || join(env.HOME || homedir(), ".local", "state");
  return join(base, "remote-agent-stack", "agy-sessions");
}

export function workspaceStateKey(workspacePath) {
  return createHash("sha256").update(workspacePath, "utf8").digest("hex").slice(0, 32);
}

export async function recordWorkspaceConversation({
  cwd,
  conversationId,
  env = process.env,
  now = new Date(),
} = {}) {
  if (typeof cwd !== "string" || !cwd.trim()) return null;
  if (typeof conversationId !== "string" || !/^[A-Za-z0-9._-]{1,128}$/.test(conversationId.trim())) {
    return null;
  }
  let physicalCwd;
  try {
    physicalCwd = await realpath(cwd);
  } catch {
    physicalCwd = resolve(cwd);
  }
  const target = join(agySessionStateDir(env), `${workspaceStateKey(physicalCwd)}.json`);
  await mkdir(dirname(target), { recursive: true });
  const tempPath = `${target}.tmp.${process.pid}.${randomBytes(4).toString("hex")}`;
  const payload = {
    version: 1,
    conversationId: conversationId.trim(),
    cwd: physicalCwd,
    updatedAt: now.toISOString(),
  };
  await writeFile(tempPath, `${JSON.stringify(payload, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  await rename(tempPath, target);
  return target;
}

export function parseAgySelfAddress(env = process.env) {
  const raw = env[AGY_ENV.selfAddress];
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = canonicalizeMailboxAddress(raw.trim());
    if (parsed.provider !== AGY_PROVIDER || parsed.machine !== undefined) return null;
    return parsed.address;
  } catch {
    return null;
  }
}

export function launchAgyWatcher({
  env = process.env,
  conversationId,
  spawnProcess = spawn,
  execPath = process.execPath,
  watcherPath = defaultWatcherPath,
} = {}) {
  const childEnv = {
    ...env,
    ...(conversationId && !env[AGY_ENV.conversationId]
      ? { [AGY_ENV.conversationId]: conversationId }
      : {}),
  };
  try {
    readAgyEnvironment(childEnv, { conversationId });
  } catch (error) {
    if (error instanceof AgyEnvironmentError) {
      return { started: false, reason: error.message };
    }
    throw error;
  }
  try {
    const child = spawnProcess(execPath, [watcherPath], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: childEnv,
    });
    child.on?.("error", () => {});
    child.unref?.();
    return { started: true, pid: child.pid };
  } catch (error) {
    return { started: false, reason: `watcher spawn failed: ${error?.code ?? "UNKNOWN"}` };
  }
}

async function pendingCountFor(address, createMailbox = createConfiguredMailbox) {
  try {
    const mailbox = createMailbox({ terminalPokeCli: null });
    const envelopes = await mailbox.checkLocal(address);
    return envelopes.length;
  } catch {
    return 0;
  }
}

export async function handleSessionStart(
  payload,
  {
    env = process.env,
    spawnProcess = spawn,
    execPath = process.execPath,
    watcherPath = defaultWatcherPath,
    createMailbox = createConfiguredMailbox,
    recordConversation = recordWorkspaceConversation,
  } = {},
) {
  const input = payload && typeof payload === "object" ? payload : {};
  const address = parseAgySelfAddress(env);
  const conversationId = input.conversationId ?? env[AGY_ENV.conversationId];
  const cwd = input.cwd ?? (Array.isArray(input.workspacePaths) ? input.workspacePaths[0] : undefined);

  if ((address || env.AGY_AGENT_STACK === "1") && cwd && conversationId) {
    try {
      await recordConversation({ cwd, conversationId, env });
    } catch {
      // Recording workspace conversation is best-effort and must never fail startup.
    }
  }

  if (!address) return {};

  const watchResult = launchAgyWatcher({
    env,
    conversationId,
    spawnProcess,
    execPath,
    watcherPath,
  });

  const injectSteps = [];
  if (!watchResult.started) {
    injectSteps.push({
      systemMessage: {
        systemMessage:
          `Mailbox bridge for ${address}: Antigravity hooks do not inherit the Language Server ` +
          `endpoint, so start the live detached mailbox watcher once from a shell command: ` +
          `node "${watcherPath}" --start (idempotent; exits automatically when agy stops).`,
      },
    });
  }

  const pending = await pendingCountFor(address, createMailbox);
  if (pending > 0) {
    injectSteps.push({
      systemMessage: {
        systemMessage:
          `You have ${pending} unread mailbox envelope(s) for ${address}. ` +
          `Run: node "${MAILBOX_CLI_PATH}" check --name ${address} and follow the mailbox skill receive workflow.`,
      },
    });
  }
  if (injectSteps.length > 0) {
    return { injectSteps };
  }
  return {};
}

export async function handleStop(
  payload,
  {
    env = process.env,
    createMailbox = createConfiguredMailbox,
  } = {},
) {
  const input = payload && typeof payload === "object" ? payload : {};
  const address = parseAgySelfAddress(env);
  if (!address) return {};
  if (input.terminationReason && input.terminationReason !== "NO_TOOL_CALL") return {};
  if (input.fullyIdle === false || input.continuationActive === true) return {};

  const pending = await pendingCountFor(address, createMailbox);
  if (pending > 0) {
    return {
      decision: "continue",
      reason:
        `You have ${pending} pending mailbox envelope(s) for ${address}. ` +
        `Run: node "${MAILBOX_CLI_PATH}" check --name ${address}, then read and ack each envelope.`,
    };
  }
  return {};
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

function parseEventArg(argv) {
  const idx = argv.indexOf("--event");
  if (idx !== -1 && argv[idx + 1]) return argv[idx + 1];
  return "session-start";
}

async function main() {
  const event = parseEventArg(process.argv.slice(2));
  let output = {};
  try {
    const raw = (await readStdin()).trim();
    const payload = raw ? JSON.parse(raw) : {};
    output =
      event === "stop"
        ? await handleStop(payload)
        : await handleSessionStart(payload);
  } catch {
    output = {};
  }
  process.stdout.write(`${JSON.stringify(output)}\n`);
}

if (isMainModule(import.meta.url)) await main();
