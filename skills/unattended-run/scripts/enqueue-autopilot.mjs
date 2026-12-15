#!/usr/bin/env node

import { spawn } from "node:child_process";
import { constants as fsConstants } from "node:fs";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const usage =
  "usage: enqueue-autopilot.mjs (--target-session ID | --target-tmux NAME) <objective-file>";

class InputError extends Error {
  constructor(message, exitCode = 64) {
    super(message);
    this.exitCode = exitCode;
  }
}

function parseTimeout(value) {
  if (!/^[0-9]+$/.test(value)) {
    throw new InputError("timeout must be between 1 and 360 seconds");
  }
  const timeout = Number(value);
  if (timeout < 1 || timeout > 360) {
    throw new InputError("timeout must be between 1 and 360 seconds");
  }
  return String(timeout);
}

function validateObjective(text) {
  if (!/\S/u.test(text)) {
    throw new InputError("objective file must contain a non-empty objective");
  }
  if (text.includes("<SLOT>")) {
    throw new InputError("objective still contains an unresolved <SLOT>");
  }

  const lines = text.split("\n");
  const firstInstruction = lines.find((line) => /\S/u.test(line))?.trimStart();
  if (
    firstInstruction?.startsWith("/autopilot") ||
    firstInstruction?.startsWith("/goal")
  ) {
    throw new InputError("objective file must contain only the objective body");
  }
  if (
    firstInstruction?.startsWith("/allow-all") ||
    lines.some((line) => /^\/allow-all(?:\s|$)/u.test(line.trimStart()))
  ) {
    throw new InputError("permission changes remain user-controlled");
  }
}

function runRequest(requestCli, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [requestCli, ...args], {
      windowsHide: true,
      stdio: ["ignore", "inherit", "inherit"],
    });
    child.on("error", reject);
    child.on("close", (code) => resolve(Number.isInteger(code) ? code : 1));
  });
}

function notifyFailure() {
  if (process.platform !== "darwin") return;
  const child = spawn(
    "osascript",
    [
      "-e",
      'display notification "Autopilot handoff failed. The helper output shows the session-control request and receipt paths." with title "Copilot unattended run"',
    ],
    { stdio: "ignore" },
  );
  child.on("error", () => {});
}

async function main() {
  const [targetFlag, target, objectiveFile, ...extra] = process.argv.slice(2);
  if (
    !["--target-session", "--target-tmux"].includes(targetFlag) ||
    !target ||
    !objectiveFile ||
    extra.length > 0
  ) {
    throw new InputError(usage);
  }

  const timeout = parseTimeout(
    process.env.AUTOPILOT_HANDOFF_TIMEOUT_SECONDS || "360",
  );
  const requestCli =
    process.env.SESSION_CONTROL_REQUEST_CLI ||
    process.env.SESSION_INBOX_REQUEST_CLI ||
    join(scriptDirectory, "../../../extensions/session-control/request.mjs");
  let snapshot;
  try {
    snapshot = await readFile(objectiveFile);
  } catch {
    throw new InputError(usage);
  }
  validateObjective(snapshot.toString("utf8"));
  try {
    await access(requestCli, fsConstants.R_OK);
  } catch {
    throw new InputError("session-control request helper is unavailable", 2);
  }

  const temporaryDirectory = await mkdtemp(
    join(tmpdir(), "copilot-autopilot-objective-"),
  );
  const snapshotPath = join(temporaryDirectory, "objective.txt");
  try {
    await writeFile(snapshotPath, snapshot, { mode: 0o600 });
    const exitCode = await runRequest(requestCli, [
      "autopilot",
      targetFlag,
      target,
      "--prompt-file",
      snapshotPath,
      "--timeout",
      timeout,
    ]);
    if (exitCode !== 0) {
      notifyFailure();
      console.error(
        `enqueue-autopilot: autopilot handoff failed with exit status ${exitCode}; see the session-control output above`,
      );
    }
    return exitCode;
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  if (error instanceof InputError) {
    console.error(`enqueue-autopilot: ${error.message}`);
    process.exitCode = error.exitCode;
  } else {
    console.error(error);
    process.exitCode = 1;
  }
}
