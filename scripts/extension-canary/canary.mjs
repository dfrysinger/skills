#!/usr/bin/env node
// Daily extension canary: runs the free contract check every day and the live
// smoke test only when the Copilot CLI version changes, then reports changes in
// health by Mac notification and mailbox mail.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { link, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { repoRoot, runContract } from "./contract.mjs";
import { DEFAULT_MODEL, runLive } from "./live.mjs";

const execFileAsync = promisify(execFile);
const LABEL = "com.dfrysinger.extension-canary";
const KEEP_RUNS = 30;
const LIVE_ATTEMPTS_PER_VERSION = 2;

export const canaryHome = () =>
  process.env.EXTENSION_CANARY_HOME ?? join(homedir(), ".copilot", "extension-canary");

const day = (iso) => (iso ? iso.slice(0, 10) : undefined);

// The live test costs premium requests, so it runs once per CLI version: a
// failure gets one retry on a later day, after which only a new version or
// --force runs it again. --force is a manual override and also runs past a
// failed contract check.
export function liveDecision(state, version, now, { force = false, skip = false, contractOk = true } = {}) {
  if (skip) return { run: false, reason: "skipped by --skip-live" };
  if (force) return { run: true, reason: "forced" };
  if (!contractOk) return { run: false, reason: "contract check failed" };
  const live = state.live;
  if (!live || live.version !== version) return { run: true, reason: `new CLI version ${version}` };
  if (live.ok) return { run: false, reason: `already passed on ${version}` };
  if (live.attempts >= LIVE_ATTEMPTS_PER_VERSION) {
    return { run: false, reason: `failed ${live.attempts} times on ${version}; waiting for a new version or --force` };
  }
  if (day(live.at) === day(now)) return { run: false, reason: "already failed today; retrying on a later day" };
  return { run: true, reason: `retrying the failed live test on ${version}` };
}

function liveFailure(live) {
  const failed = live.steps?.find((step) => !step.ok);
  return failed ? `${failed.step}: ${failed.error}` : live.error ?? "failed";
}

// One line per distinct problem, so notifications fire only when the set of
// problems changes rather than every day the same failure persists.
export function failureSignature({ contract, live }) {
  const problems = [];
  if (contract && !contract.ok) {
    for (const failure of contract.failures ?? []) problems.push(`contract: ${failure}`);
  }
  if (live && !live.ok) problems.push(`live: ${liveFailure(live)}`);
  return problems.sort().join("\n");
}

export function notificationFor(previousSignature, signature, version) {
  if (signature && signature !== previousSignature) {
    return {
      summary: `Extension canary failed on Copilot CLI ${version}`,
      message: signature,
    };
  }
  if (!signature && previousSignature) {
    return {
      summary: `Extension canary recovered on Copilot CLI ${version}`,
      message: `Every check passes again. The earlier problems were:\n${previousSignature}`,
    };
  }
  return null;
}

async function readState(home) {
  try {
    return JSON.parse(await readFile(join(home, "state.json"), "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return {};
    throw error;
  }
}

async function writeJson(path, value) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`);
  await rename(temporary, path);
}

function processAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

async function acquireLock(home) {
  const path = join(home, "lock");
  await mkdir(home, { recursive: true });
  // Write the pid first and publish it with link(), so no contender ever reads
  // a lock file that exists but is still empty.
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, `${process.pid}\n`);
  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        await link(temporary, path);
        return async () => rm(path, { force: true });
      } catch (error) {
        if (error?.code !== "EEXIST") throw error;
        const holder = Number.parseInt(await readFile(path, "utf8").catch(() => ""), 10);
        if (Number.isInteger(holder) && processAlive(holder)) return null;
        await rm(path, { force: true });
      }
    }
    return null;
  } finally {
    await rm(temporary, { force: true });
  }
}

// Returns whether any channel delivered the alert.
async function notify({ summary, message }, { mailTo, root, log }) {
  let delivered = false;
  if (process.platform === "darwin") {
    const script = `display notification ${JSON.stringify(message.split("\n")[0])} with title ${JSON.stringify(summary)}`;
    await execFileAsync("osascript", ["-e", script])
      .then(() => { delivered = true; })
      .catch((error) => log(`notification failed: ${error.message}`));
  }
  if (mailTo) {
    await execFileAsync(
      process.execPath,
      [join(root, "skills/mailbox/scripts/mailbox.mjs"), "send", mailTo, "--summary", summary, "--message", message],
      { timeout: 60_000 },
    )
      .then(() => { delivered = true; })
      .catch((error) => log(`mailbox send to ${mailTo} failed: ${error.message}`));
  }
  return delivered;
}

async function pruneRuns(runsDir) {
  const files = (await readdir(runsDir)).filter((file) => file.endsWith(".json")).sort();
  for (const file of files.slice(0, Math.max(0, files.length - KEEP_RUNS))) {
    await rm(join(runsDir, file), { force: true });
  }
}

export async function runCanary({
  home = canaryHome(),
  root = repoRoot,
  copilotBin = "copilot",
  model = DEFAULT_MODEL,
  mailTo,
  force = false,
  skipLive = false,
  notifyChanges = true,
  now = () => new Date().toISOString(),
  contractRunner = runContract,
  liveRunner = runLive,
  notifier = notify,
  log = (line) => console.log(line),
} = {}) {
  const release = await acquireLock(home);
  if (!release) {
    log("canary: another run is in progress; skipping");
    return { ok: true, skipped: true };
  }
  try {
    const state = await readState(home);
    const startedAt = now();
    let contract;
    try {
      contract = await contractRunner({ copilotBin, root });
    } catch (error) {
      contract = { ok: false, failures: [`could not run: ${error.message}`] };
    }
    const version = contract.version ?? state.contract?.version ?? "unknown";
    log(`contract: ${contract.ok ? "pass" : "FAIL"} on Copilot CLI ${version}`);
    for (const failure of contract.failures ?? []) log(`  ${failure}`);

    const decision = liveDecision(state, version, startedAt, {
      force,
      skip: skipLive,
      contractOk: contract.ok,
    });
    log(`live: ${decision.run ? "running" : "not running"} (${decision.reason})`);
    let live;
    if (decision.run) {
      try {
        live = await liveRunner({ root, copilotBin, model, log });
      } catch (error) {
        live = { ok: false, error: error.message, steps: [] };
      }
      log(`live: ${live.ok ? "pass" : "FAIL"}${live.dir && !live.ok ? `; evidence in ${live.dir}` : ""}`);
      if (live.ok && live.dir) await rm(live.dir, { recursive: true, force: true });
      const attempts = state.live?.version === version && !state.live.ok ? state.live.attempts + 1 : 1;
      state.live = live.ok
        ? { version, ok: true, at: startedAt, attempts }
        : { version, ok: false, at: startedAt, attempts, dir: live.dir, failure: liveFailure(live) };
    }

    // A live failure that was not rerun still counts toward health, with the
    // same text so it does not notify again.
    const carriedLive = !live && state.live?.version === version && !state.live.ok
      ? { ok: false, error: state.live.failure }
      : live;
    const signature = failureSignature({ contract, live: carriedLive });
    const message = notificationFor(state.notifiedSignature ?? "", signature, version);
    // Record the problem set only once an alert about it went out, so a run
    // with --no-notify or a failed delivery leaves the alert for the next run.
    const notified = Boolean(message && notifyChanges && (await notifier(message, { mailTo, root, log })));
    if (!message || notified) state.notifiedSignature = signature;
    state.contract = { version, ok: contract.ok, at: startedAt };

    const record = {
      startedAt,
      finishedAt: now(),
      version,
      contract: { ok: contract.ok, failures: contract.failures ?? [], checked: contract.checked },
      live: live ? { ok: live.ok, reason: decision.reason, dir: live.ok ? undefined : live.dir, steps: live.steps, error: live.error } : { skipped: decision.reason },
      signature,
      notified,
    };
    const runsDir = join(home, "runs");
    await writeJson(join(runsDir, `${startedAt.replace(/[:.]/g, "-")}.json`), record);
    await pruneRuns(runsDir);
    await writeJson(join(home, "state.json"), state);
    return { ok: !signature, ...record };
  } finally {
    await release();
  }
}

function plistFor({ node, script, copilotBin, mailTo, hour, minute, logPath }) {
  const escape = (value) =>
    String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const args = [node, script, "run", "--copilot", copilotBin, ...(mailTo ? ["--mail-to", mailTo] : [])];
  const path = [dirname(copilotBin), dirname(node), join(homedir(), ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"];
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${args.map((arg) => `    <string>${escape(arg)}</string>`).join("\n")}
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>${escape([...new Set(path)].join(":"))}</string>
  </dict>
  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key>
    <integer>${hour}</integer>
    <key>Minute</key>
    <integer>${minute}</integer>
  </dict>
  <key>StandardOutPath</key>
  <string>${escape(logPath)}</string>
  <key>StandardErrorPath</key>
  <string>${escape(logPath)}</string>
</dict>
</plist>
`;
}

const plistPath = () => join(homedir(), "Library", "LaunchAgents", `${LABEL}.plist`);
const domain = () => `gui/${process.getuid()}`;

async function install({ copilotBin, mailTo, hour, minute }) {
  if (process.platform !== "darwin") throw new Error("install uses launchd and only runs on macOS");
  const resolvedCopilot = copilotBin.includes("/")
    ? resolve(copilotBin)
    : (await execFileAsync("/usr/bin/which", [copilotBin])).stdout.trim();
  // Prefer the PATH entry (for example /opt/homebrew/bin/node) over the
  // versioned path process.execPath resolves to, which a node upgrade removes.
  const node = await execFileAsync("/usr/bin/which", ["node"])
    .then(({ stdout }) => stdout.trim() || process.execPath)
    .catch(() => process.execPath);
  const home = canaryHome();
  await mkdir(home, { recursive: true });
  const plist = plistFor({
    node,
    script: fileURLToPath(import.meta.url),
    copilotBin: resolvedCopilot,
    mailTo,
    hour,
    minute,
    logPath: join(home, "launchd.log"),
  });
  await mkdir(dirname(plistPath()), { recursive: true });
  await writeFile(plistPath(), plist);
  await execFileAsync("launchctl", ["bootout", `${domain()}/${LABEL}`]).catch(() => {});
  await execFileAsync("launchctl", ["bootstrap", domain(), plistPath()]);
  console.log(`installed ${LABEL}: daily at ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}, script ${fileURLToPath(import.meta.url)}`);
}

async function uninstall() {
  await execFileAsync("launchctl", ["bootout", `${domain()}/${LABEL}`]).catch(() => {});
  await rm(plistPath(), { force: true });
  console.log(`uninstalled ${LABEL}; state remains in ${canaryHome()}`);
}

async function status() {
  const home = canaryHome();
  const state = await readState(home);
  const loaded = await execFileAsync("launchctl", ["print", `${domain()}/${LABEL}`])
    .then(() => true)
    .catch(() => false);
  console.log(`launchd job: ${loaded ? "loaded" : "not loaded"} (${plistPath()}${existsSync(plistPath()) ? "" : ", missing"})`);
  console.log(`contract: ${state.contract ? `${state.contract.ok ? "pass" : "FAIL"} on ${state.contract.version} at ${state.contract.at}` : "never run"}`);
  console.log(`live: ${state.live ? `${state.live.ok ? "pass" : "FAIL"} on ${state.live.version} at ${state.live.at} (attempt ${state.live.attempts})` : "never run"}`);
  if (state.notifiedSignature) console.log(`open problems:\n${state.notifiedSignature}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command = "run", ...args] = process.argv.slice(2);
  const option = (flag) => {
    const index = args.indexOf(flag);
    return index >= 0 ? args[index + 1] : undefined;
  };
  try {
    if (command === "run") {
      const result = await runCanary({
        copilotBin: option("--copilot") ?? "copilot",
        model: option("--model") ?? DEFAULT_MODEL,
        mailTo: option("--mail-to"),
        force: args.includes("--force"),
        skipLive: args.includes("--skip-live"),
        notifyChanges: !args.includes("--no-notify"),
      });
      process.exitCode = result.ok ? 0 : 1;
    } else if (command === "install") {
      const [hour, minute] = (option("--at") ?? "09:15").split(":").map(Number);
      if (!(hour >= 0 && hour < 24 && minute >= 0 && minute < 60)) throw new Error("--at takes HH:MM");
      await install({ copilotBin: option("--copilot") ?? "copilot", mailTo: option("--mail-to"), hour, minute });
    } else if (command === "uninstall") {
      await uninstall();
    } else if (command === "status") {
      await status();
    } else {
      console.error("usage: canary.mjs <run|install|uninstall|status> [--copilot BIN] [--model M] [--mail-to NAME] [--force] [--skip-live] [--no-notify] [--at HH:MM]");
      process.exitCode = 64;
    }
  } catch (error) {
    console.error(`canary: error: ${error.message}`);
    process.exitCode = 2;
  }
}
