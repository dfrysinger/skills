#!/usr/bin/env node

// Long-lived Antigravity CLI (`agy`) mailbox watcher.
//
// Started detached by the `SessionStart` hook (`agy-mailbox-hook.mjs`) with
// the Antigravity Language Server environment inherited (never passed on argv).
// Polls the session's local `agy:<name>` and remote `agy:<name>@<machine>`
// mailboxes, and wakes the live conversation via `agy agentapi send-message`.
// Exits cleanly once the Language Server shuts down.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  AgyEnvironmentError,
  agySessionGeneration,
  checkAgyServerAlive,
  createAgyWakeupAdapter,
  isMainModule,
  readAgyEnvironment,
} from "./agy-mailbox-adapter.mjs";
import { MailboxConfigurationError, createConfiguredMailbox } from "./mailbox-core.mjs";

const SELF_PATH = fileURLToPath(import.meta.url);

const DEFAULT_INTERVAL_MS = 1_000;
const DEFAULT_LIVENESS_MS = 3_000;
const MAX_CONSECUTIVE_HEALTH_FAILURES = 3;

export async function runAgyWatcher({
  env = process.env,
  createMailbox = createConfiguredMailbox,
  mailboxOptions = {},
  signal,
  intervalMs = DEFAULT_INTERVAL_MS,
  livenessMs = DEFAULT_LIVENESS_MS,
  checkAlive = checkAgyServerAlive,
  adapterOptions = {},
} = {}) {
  const config = readAgyEnvironment(env);
  const generation = agySessionGeneration(config.lsAddress, config.conversationId);
  if (!(await checkAlive(config.lsAddress))) {
    return { generation, started: false };
  }

  const adapter = createAgyWakeupAdapter({
    address: config.address,
    lsAddress: config.lsAddress,
    csrfToken: config.csrfToken,
    conversationId: config.conversationId,
    agentapiExe: config.agentapiExe,
    checkAlive,
    ...adapterOptions,
  });
  const mailbox = createMailbox({
    terminalPokeCli: null,
    ...mailboxOptions,
    wakeupAdapters: { agy: adapter },
  });

  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  else signal?.addEventListener("abort", abort, { once: true });

  let consecutiveFailures = 0;
  let checking = false;
  const livenessTimer = setInterval(async () => {
    if (checking || controller.signal.aborted) return;
    checking = true;
    try {
      const alive = await checkAlive(config.lsAddress);
      if (alive) {
        consecutiveFailures = 0;
      } else {
        consecutiveFailures += 1;
        if (consecutiveFailures >= MAX_CONSECUTIVE_HEALTH_FAILURES) {
          abort();
        }
      }
    } catch {
      consecutiveFailures += 1;
      if (consecutiveFailures >= MAX_CONSECUTIVE_HEALTH_FAILURES) {
        abort();
      }
    } finally {
      checking = false;
    }
  }, livenessMs);
  livenessTimer.unref?.();

  try {
    const watches = mailbox.watchAddresses(config.address).map((address) =>
      mailbox.watch(address, {
        generation,
        intervalMs,
        signal: controller.signal,
      }),
    );
    try {
      await Promise.all(watches);
    } catch (error) {
      controller.abort();
      await Promise.allSettled(watches);
      throw error;
    }
  } finally {
    clearInterval(livenessTimer);
    signal?.removeEventListener("abort", abort);
  }
  return { generation, started: true };
}

export async function startDetachedAgyWatcher({
  env = process.env,
  spawnProcess = spawn,
  execPath = process.execPath,
  watcherPath = SELF_PATH,
  checkAlive = checkAgyServerAlive,
} = {}) {
  const config = readAgyEnvironment(env);
  if (!(await checkAlive(config.lsAddress))) {
    return { started: false, address: config.address, reason: "agy language server is not reachable" };
  }
  const child = spawnProcess(execPath, [watcherPath], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    env,
  });
  child.on?.("error", () => {});
  child.unref?.();
  return { started: true, pid: child.pid, address: config.address };
}

async function main() {
  if (process.argv.includes("--start")) {
    try {
      const outcome = await startDetachedAgyWatcher();
      process.stdout.write(`${JSON.stringify(outcome)}\n`);
      if (!outcome.started) process.exitCode = 1;
    } catch (error) {
      const safe =
        error instanceof AgyEnvironmentError || error instanceof MailboxConfigurationError
          ? error.message
          : `unexpected error ${error?.code ?? error?.name ?? ""}`.trim();
      process.stderr.write(`agy-mailbox-watcher: ${safe}\n`);
      process.exitCode = 1;
    }
    return;
  }
  const controller = new AbortController();
  for (const name of ["SIGINT", "SIGTERM", "SIGBREAK"]) {
    process.on(name, () => controller.abort());
  }
  try {
    await runAgyWatcher({ signal: controller.signal });
  } catch (error) {
    const safe =
      error instanceof AgyEnvironmentError || error instanceof MailboxConfigurationError
        ? error.message
        : `unexpected error ${error?.code ?? error?.name ?? ""}`.trim();
    process.stderr.write(`agy-mailbox-watcher: ${safe}\n`);
    process.exitCode = 1;
  }
}

if (isMainModule(import.meta.url)) await main();
