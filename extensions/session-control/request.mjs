#!/usr/bin/env node

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { createDiagnosticLogger, errorDetails } from "./diagnostics.mjs";
import {
  emitSessionControlDeprecation,
  resolveSessionControlRoot,
} from "./storage-root.mjs";

const rootSelection = resolveSessionControlRoot();
const root = rootSelection.root;
emitSessionControlDeprecation(rootSelection);
const sessionStateRoot =
  process.env.COPILOT_SESSION_STATE_ROOT ??
  join(homedir(), ".copilot", "session-state");
const diagnostics = createDiagnosticLogger(
  root,
  `requests-${new Date().toISOString().slice(0, 10)}.jsonl`,
  { component: "request", pid: process.pid },
);
if (rootSelection.deprecation) {
  diagnostics.log("storage.deprecated", {
    source: rootSelection.source,
    message: rootSelection.deprecation,
  });
}
process.on("uncaughtException", (error) => {
  diagnostics.log("request.crashed", { error: errorDetails(error) });
  console.error(error);
  process.exit(1);
});

function usage(message) {
  if (message) {
    diagnostics.log("request.invalid", { error: { message } });
    console.error(`session-control-request: ${message}`);
  }
  console.error(
    "usage: request.mjs <send|autopilot|reload-extensions> (--target-name NAME | --target-tmux NAME | --target-session ID) [options]",
  );
  process.exit(64);
}

function parseArgs(argv) {
  const [kind, ...rest] = argv;
  if (!["send", "autopilot", "reload-extensions"].includes(kind)) {
    usage("invalid request kind");
  }
  const options = { kind };
  for (let index = 0; index < rest.length; index += 1) {
    const flag = rest[index];
    const value = rest[index + 1];
    if (!flag.startsWith("--") || value === undefined) usage(`invalid option ${flag}`);
    options[flag.slice(2)] = value;
    index += 1;
  }
  return options;
}

async function readRequiredFile(path, label) {
  if (!path) usage(`${label} is required`);
  const text = await readFile(path, "utf8");
  if (!text) usage(`${label} must not be empty`);
  return text;
}

async function waitForTestPublishGate() {
  const gate = process.env.SESSION_CONTROL_TEST_PUBLISH_GATE;
  if (!gate) return;
  await writeFile(`${gate}.ready`, "ready\n");
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    try {
      await readFile(`${gate}.release`);
      return;
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("timed out waiting for test publication gate");
}

const options = parseArgs(process.argv.slice(2));
const targetCount = [
  options["target-name"],
  options["target-tmux"],
  options["target-session"],
].filter(Boolean).length;
if (targetCount !== 1) {
  usage("provide exactly one target");
}
const timeoutSeconds = Number(options.timeout ?? "15");
if (!Number.isFinite(timeoutSeconds) || timeoutSeconds < 0) usage("invalid --timeout");

// An extension reload replaces the extension process, but the old heartbeat
// stays fresh until it ages out. Heartbeats are local, so a heartbeat whose
// process has exited cannot be the target. Heartbeats without a pid stay live.
function extensionProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

// A reload leaves the exited generation's heartbeat fresh for a moment before
// the replacement writes its own, so wait briefly instead of failing.
const RELOAD_WAIT_MS = 10_000;

async function scanInstances(instancesDir, target) {
  let names;
  try {
    names = await readdir(instancesDir);
  } catch (error) {
    if (error?.code === "ENOENT") {
      usage(`no live session-control instance for ${target.targetName ?? target.tmuxSession ?? target.sessionId}`);
    }
    throw error;
  }
  const freshInstances = [];
  const exitedInstances = [];
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    try {
      const instance = JSON.parse(await readFile(join(instancesDir, name), "utf8"));
      const age = Date.now() - Date.parse(instance.updatedAt);
      if (
        instance.sessionId &&
        instance.generation &&
        Number.isFinite(age) &&
        age >= 0 &&
        age <= 15_000
      ) {
        (extensionProcessAlive(instance.pid) ? freshInstances : exitedInstances).push(instance);
      }
    } catch {
      // A concurrently replaced or malformed heartbeat is not a live target.
    }
  }
  return { freshInstances, exitedInstances };
}

function matchInstances(instances, { targetName, tmuxSession, sessionId }) {
  if (targetName) {
    const tmuxMatches = instances.filter((instance) => instance.tmuxSession === targetName);
    if (tmuxMatches.length > 0) return { matches: tmuxMatches, resolvedBy: "tmux" };
    return {
      matches: instances.filter((instance) => instance.sessionName === targetName),
      resolvedBy: "session-name",
    };
  }
  if (tmuxSession) {
    return {
      matches: instances.filter((instance) => instance.tmuxSession === tmuxSession),
      resolvedBy: "tmux",
    };
  }
  return {
    matches: instances.filter((instance) => instance.sessionId === sessionId),
    resolvedBy: "session-id",
  };
}

async function resolveTarget({ targetName, tmuxSession, sessionId }) {
  const instancesDir = join(root, "instances");
  const target = { targetName, tmuxSession, sessionId };
  const deadline = Date.now() + RELOAD_WAIT_MS;
  let matches;
  let resolvedBy;
  let reloading = false;
  for (;;) {
    const { freshInstances, exitedInstances } = await scanInstances(instancesDir, target);
    ({ matches, resolvedBy } = matchInstances(freshInstances, target));
    if (matches.length > 0) break;
    // Once a reload is seen, keep waiting even if the old heartbeat ages out.
    reloading ||= matchInstances(exitedInstances, target).matches.length > 0;
    if (!reloading || Date.now() >= deadline) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (matches.length !== 1) {
    const label = targetName ?? tmuxSession ?? sessionId;
    diagnostics.log("target.unresolved", {
      targetType: targetName ? "name" : tmuxSession ? "tmux" : "session",
      target: label,
      resolvedBy,
      freshMatches: matches.map((match) => ({
        sessionId: match.sessionId,
        generation: match.generation,
      })),
    });
    usage(
      matches.length === 0
        ? `no fresh session-control instance for ${label}`
        : `multiple fresh session-control instances for ${label}`,
    );
  }
  return {
    ...(targetName ? { targetName, resolvedBy } : {}),
    ...(tmuxSession ? { tmuxSession } : {}),
    sessionId: matches[0].sessionId,
    generation: matches[0].generation,
  };
}

const target = options["target-name"]
  ? await resolveTarget({ targetName: options["target-name"] })
  : options["target-tmux"]
    ? await resolveTarget({ tmuxSession: options["target-tmux"] })
    : await resolveTarget({ sessionId: options["target-session"] });
const id = `${new Date().toISOString().replaceAll(/[-:.]/g, "")}-${process.pid}-${randomBytes(4).toString("hex")}`;
const request = {
  id,
  createdAt: new Date().toISOString(),
  target,
  kind: options.kind,
  ...(options["dedupe-key"] ? { dedupeKey: options["dedupe-key"] } : {}),
};
diagnostics.setContext({
  requestId: id,
  kind: options.kind,
  targetSessionId: target.sessionId,
  targetGeneration: target.generation,
});

switch (options.kind) {
  case "send":
    request.prompt = await readRequiredFile(options["prompt-file"], "--prompt-file");
    request.mode = options.mode ?? "immediate";
    if (request.mode !== "immediate") usage("--mode must be immediate");
    if (options["agent-mode"]) {
      if (!["interactive", "plan", "autopilot", "shell"].includes(options["agent-mode"])) {
        usage("invalid --agent-mode");
      }
      request.agentMode = options["agent-mode"];
    }
    break;
  case "autopilot":
    request.prompt = (
      await readRequiredFile(options["prompt-file"], "--prompt-file")
    ).replace(/(?:\r?\n)+$/, "");
    if (!request.prompt) usage("--prompt-file must contain a non-empty objective");
    break;
  case "reload-extensions":
    break;
}

const pendingDir = join(root, "pending");
const completedPath = join(root, "completed", `${id}.json`);
const failedPath = join(root, "failed", `${id}.json`);
const temporaryPath = join(pendingDir, `.${id}.tmp`);
const pendingPath = join(pendingDir, `${id}.json`);
await mkdir(pendingDir, { recursive: true, mode: 0o700 });
await writeFile(temporaryPath, `${JSON.stringify(request, null, 2)}\n`, { mode: 0o600 });
const sessionDir = join(sessionStateRoot, target.sessionId);
await mkdir(sessionDir, { recursive: true, mode: 0o700 });
const rotationBarrier = join(sessionDir, "rotation.barrier");
if (process.platform === "darwin") {
  const deliveryLock = join(sessionDir, "delivery.lock");
  const status = await new Promise((resolve, reject) => {
    const child = spawn(
      "/usr/bin/lockf",
      [
        "-k",
        "-t",
        "10",
        deliveryLock,
        "/bin/sh",
        "-c",
        'if [ -e "$1" ]; then exit 73; fi; /bin/mv "$2" "$3"',
        "publish-session-control-request",
        rotationBarrier,
        temporaryPath,
        pendingPath,
      ],
      { stdio: "ignore" },
    );
    child.on("error", reject);
    child.on("exit", (code, signal) => {
      if (signal) reject(new Error(`request publication lock exited on ${signal}`));
      else resolve(code);
    });
  });
  if (status === 73) {
    await rm(temporaryPath, { force: true });
    usage("session rotation is blocking new inbox work");
  }
  if (status !== 0) {
    await rm(temporaryPath, { force: true });
    throw new Error(`request publication lock failed with exit ${status}`);
  }
} else {
  try {
    await readFile(rotationBarrier);
    await rm(temporaryPath, { force: true });
    usage("session rotation is blocking new inbox work");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  await waitForTestPublishGate();
  await rename(temporaryPath, pendingPath);
  try {
    await readFile(rotationBarrier);
    try {
      await rename(pendingPath, temporaryPath);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
      throw new Error(
        "session rotation started while the published request was claimed; outcome is ambiguous",
      );
    }
    await rm(temporaryPath, { force: true });
    usage("session rotation is blocking new inbox work");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
}
diagnostics.log("request.published", {
  requestPath: pendingPath,
  hasDedupeKey: Boolean(request.dedupeKey),
  mode: request.mode,
  agentMode: request.agentMode,
});
console.log(`request: ${pendingPath}`);

if (timeoutSeconds === 0) process.exit(0);

const deadline = Date.now() + timeoutSeconds * 1_000;
while (Date.now() < deadline) {
  for (const [path, success] of [
    [completedPath, true],
    [failedPath, false],
  ]) {
    try {
      const receipt = JSON.parse(await readFile(path, "utf8"));
      diagnostics.log(success ? "receipt.completed" : "receipt.failed", {
        receiptPath: path,
        receiptStatus: receipt.status,
        delivery: receipt.result?.delivery,
        ambiguousSideEffect: receipt.ambiguousSideEffect === true,
        error: receipt.error ? { message: receipt.error } : undefined,
      });
      console.log(`receipt: ${path}`);
      console.log(JSON.stringify(receipt));
      process.exit(success ? 0 : 1);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 200));
}

diagnostics.log("receipt.timeout", {
  timeoutSeconds,
  pendingPath,
});
console.error(`session-control-request: timed out waiting for ${id}`);
process.exit(2);
