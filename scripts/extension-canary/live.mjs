#!/usr/bin/env node
// Live smoke test: drives a real throwaway Copilot CLI session in a private
// tmux server and proves the bundled extensions still work end to end.

import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const repoRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const TRUST_PROMPTS = ["Do you trust the files in this folder?", "Confirm folder trust"];

export const DEFAULT_MODEL = "claude-haiku-4.5";

function quote(value) {
  return `'${String(value).replaceAll("'", `'\\''`)}'`;
}

export function eventsAfter(events, offset, type) {
  return events.slice(offset).filter((event) => !type || event.type === type);
}

// Sorts a failed request.mjs run by whether the request reached the session:
// "unpublished" never reached the inbox and is safe to retry, "unconfirmed"
// was published and may still be delivered, and "rejected" has a definite
// failed receipt.
export function classifyRequestFailure(error) {
  const stdout = String(error?.stdout ?? "");
  const stderr = String(error?.stderr ?? "")
    .split("\n")
    .filter((line) => line.trim() && !/DeprecationWarning|--trace-deprecation/.test(line))
    .join(" ");
  const detail = [`exit ${error?.code ?? "?"}`, stderr, stdout.trim().split("\n").at(-1)]
    .filter(Boolean)
    .join("; ");
  if (!/^request: /m.test(stdout)) return { outcome: "unpublished", detail };
  let receipt;
  for (const line of stdout.split("\n")) {
    if (!line.startsWith("{")) continue;
    try {
      receipt = JSON.parse(line);
    } catch {
      // A partial line is not a receipt.
    }
  }
  if (!receipt || receipt.ambiguousSideEffect === true || receipt.result?.messageAccepted === true) {
    return { outcome: "unconfirmed", detail };
  }
  return { outcome: "rejected", detail };
}

async function descendantsOf(roots) {
  const { stdout } = await execFileAsync("ps", ["-A", "-o", "pid=,ppid="]);
  const children = new Map();
  for (const line of stdout.split("\n")) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number);
    if (pid > 0) children.set(ppid, [...(children.get(ppid) ?? []), pid]);
  }
  const found = [...roots];
  for (let index = 0; index < found.length; index += 1) {
    found.push(...(children.get(found[index]) ?? []));
  }
  return found;
}

export async function readEvents(stateRoot, sessionId) {
  const path = join(stateRoot, sessionId, "events.jsonl");
  if (!existsSync(path)) return [];
  const events = [];
  for (const line of (await readFile(path, "utf8")).split("\n")) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line));
    } catch {
      // The writer may be mid-line; the next poll reads it whole.
    }
  }
  return events;
}

export async function runLive({
  root = repoRoot,
  copilotBin = "copilot",
  model = DEFAULT_MODEL,
  runDir,
  stateRoot = join(homedir(), ".copilot", "session-state"),
  log = console.log,
} = {}) {
  const tag = randomBytes(4).toString("hex");
  const socket = `ext-canary-${tag}`;
  const name = `ext-canary-${tag}`;
  const sessionId = randomUUID();
  const dir = runDir ?? (await mkdtemp(join(tmpdir(), "ext-canary-")));
  const workdir = join(dir, "workdir");
  const rotateLog = join(dir, "rotate.log");
  await mkdir(workdir, { recursive: true });
  const transcript = join(dir, "live.log");
  const note = async (line) => {
    const stamped = `${new Date().toISOString()} ${line}`;
    log(stamped);
    await appendFile(transcript, `${stamped}\n`);
  };
  const steps = [];
  let stepWarnings = [];
  const sessions = [sessionId];
  let trustTimer;

  const tmux = (...args) => execFileAsync("tmux", ["-L", socket, ...args], { timeout: 15_000 });
  const node = (script, args, timeout = 120_000) =>
    execFileAsync(process.execPath, [join(root, script), ...args], { cwd: dir, timeout });

  async function waitFor(label, check, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const value = await check();
      if (value) return value;
      await sleep(1_000);
    }
    throw new Error(`timed out after ${timeoutMs / 1000}s waiting for ${label}`);
  }

  async function answerTrustPrompts() {
    let panes;
    try {
      ({ stdout: panes } = await tmux("list-panes", "-a", "-F", "#{pane_id}"));
    } catch {
      return;
    }
    for (const pane of panes.split("\n").filter(Boolean)) {
      try {
        const { stdout } = await tmux("capture-pane", "-p", "-t", pane);
        if (TRUST_PROMPTS.some((text) => stdout.includes(text))) {
          await tmux("send-keys", "-t", pane, "Enter");
          await note(`answered folder trust prompt (this session only) in pane ${pane}`);
          await sleep(1_500);
        }
      } catch {
        // The pane may be replaced mid-capture during rotation.
      }
    }
  }

  // Retry only requests that were never published. A published request may
  // still be delivered after its receipt says "unconfirmed", so resending it
  // would duplicate the prompt; the event checks decide those steps instead.
  async function request(kind, args) {
    const script = "extensions/session-control/request.mjs";
    for (let attempt = 1; ; attempt += 1) {
      try {
        const { stdout } = await node(script, [kind, "--target-session", sessionId, ...args]);
        return stdout;
      } catch (error) {
        const verdict = classifyRequestFailure(error);
        await note(`request ${kind} attempt ${attempt}: ${verdict.outcome}: ${verdict.detail}`);
        if (verdict.outcome === "unconfirmed") {
          stepWarnings.push(`${kind} delivery was not confirmed`);
          return error.stdout ?? "";
        }
        if (verdict.outcome === "rejected" || attempt >= 2) {
          throw new Error(`request.mjs ${kind} failed: ${verdict.detail}`);
        }
        await sleep(5_000);
      }
    }
  }

  async function sendPrompt(prompt) {
    const file = join(dir, `prompt-${randomBytes(3).toString("hex")}.txt`);
    await writeFile(file, `${prompt}\n`);
    return request("send", ["--prompt-file", file, "--timeout", "60"]);
  }

  const events = () => readEvents(stateRoot, sessionId);
  const replied = (list, token) =>
    list.some((event) => event.type === "assistant.message" && String(event.data?.content ?? "").includes(token));
  const turnEndedAfter = (list, predicate) => {
    const start = list.findIndex(predicate);
    return start >= 0 && list.slice(start).some((event) => event.type === "assistant.turn_end");
  };

  async function step(label, body) {
    const started = Date.now();
    stepWarnings = [];
    await note(`step ${label}: start`);
    try {
      const detail = (await body()) ?? {};
      const warnings = [detail.warning, ...stepWarnings].filter(Boolean);
      if (warnings.length > 0) detail.warning = warnings.join("; ");
      steps.push({ step: label, ok: true, seconds: Math.round((Date.now() - started) / 1000), ...detail });
      await note(`step ${label}: pass${detail.warning ? ` (warning: ${detail.warning})` : ""}`);
    } catch (error) {
      steps.push({ step: label, ok: false, seconds: Math.round((Date.now() - started) / 1000), error: error.message });
      await note(`step ${label}: FAIL ${error.message}`);
      throw error;
    }
  }

  async function waitForEvents(label, offset, until, timeoutMs) {
    return waitFor(label, async () => {
      const current = eventsAfter(await events(), offset);
      return until(current) ? current : null;
    }, timeoutMs);
  }

  // A prompt the model must act on; the token reply is checked separately so a
  // model that skips the reply does not mask a working extension.
  async function promptAndWait(prompt, until, timeoutMs = 120_000) {
    const offset = (await events()).length;
    await sendPrompt(prompt);
    return { offset, list: await waitForEvents("the session to finish the prompt", offset, until, timeoutMs) };
  }

  let ok = false;
  let rotatedTo;
  let rotationLog;
  try {
    const { stdout: controlRoot } = await node("extensions/session-control/storage-root.mjs", []);
    const instancesDir = join(controlRoot.trim(), "instances");
    const launch = [
      quote(copilotBin),
      `--session-id=${sessionId}`,
      "--plugin-dir", quote(root),
      "--model", quote(model),
      "--allow-all",
      "--name", quote(name),
    ].join(" ");
    // rotate.sh relaunches whichever copilot is first on PATH, so put the
    // binary under test there.
    const path = copilotBin.includes("/")
      ? `${dirname(resolve(copilotBin))}${delimiter}${process.env.PATH ?? ""}`
      : process.env.PATH ?? "";
    await note(`launching ${name} (session ${sessionId}) with ${model} in ${workdir}`);
    await tmux(
      "new-session", "-d", "-s", name, "-x", "160", "-y", "45", "-c", workdir,
      "-e", `PATH=${path}`,
      "-e", `ROTATE_LOG=${rotateLog}`,
      "-e", `MAILBOX_STATE_ROOT=${join(dir, "mailbox-state")}`,
      launch,
    );
    trustTimer = setInterval(() => void answerTrustPrompts(), 2_000);

    await step("start", async () => {
      const instances = await waitFor("the session-control heartbeat", async () => {
        if (!existsSync(instancesDir)) return null;
        const found = (await readdir(instancesDir)).filter((file) => file.startsWith(`${sessionId}-`));
        return found.length > 0 ? found : null;
      }, 120_000);
      await sleep(3_000);
      const settled = (await readdir(instancesDir)).filter((file) => file.startsWith(`${sessionId}-`));
      if (settled.length !== 1) {
        throw new Error(`expected one session-control instance, found ${settled.length}`);
      }
      return { instances: instances.length };
    });

    await step("send", async () => {
      const token = `CANARY-SEND-${tag}`;
      const { list } = await promptAndWait(
        `Extension canary. Reply with exactly ${token} and nothing else.`,
        (current) => turnEndedAfter(current, (event) => event.type === "user.message" && String(event.data?.content).includes(token)),
      );
      return replied(list, token) ? {} : { warning: "model reply did not contain the token" };
    });

    await step("self-compact", async () => {
      const token = `CANARY-COMPACT-${tag}`;
      const prompt = [
        "Extension canary self-compact check. Call the self_compact tool now as your only action, with this brief exactly:",
        `Keep: the canary token ${token}.`,
        "Drop: everything else.",
        `After compaction: reply with exactly ${token} and do not compact again.`,
      ].join("\n");
      const done = (current) => current.some((event) => event.type === "session.compaction_complete");
      const settled = (current) => done(current) || turnEndedAfter(current, (event) => event.type === "user.message");
      const called = (current) =>
        current.some((event) => event.type === "tool.execution_start" && event.data?.toolName === "self_compact");
      let { offset, list } = await promptAndWait(prompt, settled, 180_000);
      if (!called(list)) {
        await note("model did not call self_compact; asking once more");
        ({ offset, list } = await promptAndWait(prompt, settled, 180_000));
        if (!called(list)) throw new Error("the model did not call self_compact");
      }
      list = await waitForEvents("compaction", offset, done, 180_000);
      const complete = list.find((event) => event.type === "session.compaction_complete");
      if (complete?.data?.success !== true) {
        throw new Error(`compaction did not succeed: ${JSON.stringify(complete?.data ?? null)}`);
      }
      return {};
    });

    await step("reload-then-send", async () => {
      await request("reload-extensions", []);
      const token = `CANARY-RELOAD-${tag}`;
      const offset = (await events()).length;
      await sendPrompt(`Extension canary. Reply with exactly ${token} and nothing else.`);
      await waitFor("the prompt after reload", async () =>
        turnEndedAfter(eventsAfter(await events(), offset), (event) => event.type === "user.message"), 120_000);
      return {};
    });

    await step("autopilot", async () => {
      const token = `CANARY-AUTO-${tag}`;
      const objective = join(dir, "objective.txt");
      await writeFile(objective, `Extension canary autopilot check. Reply with exactly ${token}, then mark the task complete.\n`);
      const offset = (await events()).length;
      await request("autopilot", ["--prompt-file", objective, "--timeout", "90"]);
      const list = await waitFor("autopilot to finish", async () => {
        const current = eventsAfter(await events(), offset);
        const entered = current.some((event) => event.type === "session.mode_changed" && event.data?.newMode === "autopilot");
        const finished = current.some((event) => event.type === "session.task_complete") ||
          turnEndedAfter(current, (event) => event.type === "user.message");
        return entered && finished ? current : null;
      }, 180_000);
      return replied(list, token) ? {} : { warning: "model reply did not contain the token" };
    });

    await step("rotate", async () => {
      const token = `CANARY-ROTATE-${tag}`;
      const seed = join(dir, "seed.txt");
      await writeFile(seed, `Extension canary rotation seed from session ${sessionId}. Reply with exactly ${token} and nothing else.\n`);
      const command = `bash ${quote(join(root, "skills/rotate-session/scripts/rotate.sh"))} ${sessionId} ${quote(seed)}`;
      const prompt = `Extension canary rotation check. Run this exact shell command once, then end your turn without doing anything else:\n${command}`;
      const logs = [rotateLog, `/tmp/rotate-session-${sessionId}.log`];
      const activeLog = () => logs.find((path) => existsSync(path));
      const rotateResult = async () => {
        const path = activeLog();
        if (!path) return null;
        return (await readFile(path, "utf8")).split("\n").find((line) => line.startsWith("RESULT:")) ?? null;
      };
      // Ask again only after this prompt's own turn ended without running
      // rotate.sh; a prompt still in flight must not be duplicated.
      for (let attempt = 1; ; attempt += 1) {
        const offset = (await events()).length;
        await sendPrompt(prompt);
        await waitFor("the rotation to start", async () =>
          Boolean(activeLog()) || turnEndedAfter(eventsAfter(await events(), offset), (event) =>
            event.type === "user.message" && String(event.data?.content).includes(command)),
        240_000);
        if (activeLog()) break;
        if (attempt === 2) throw new Error("the model did not run rotate.sh");
        await note("model did not run rotate.sh; asking once more");
      }
      rotationLog = activeLog();
      const result = await waitFor("the rotation result", rotateResult, 240_000);
      const match = new RegExp(
        `^RESULT: rotated from ${sessionId} to ([0-9a-f-]{36}), seeded through tmux process replacement$`,
      ).exec(result);
      if (!match) throw new Error(`rotation failed: ${result}`);
      rotatedTo = match[1];
      sessions.push(rotatedTo);
      const list = await waitFor("the replacement session to answer the seed", async () => {
        const current = await readEvents(stateRoot, rotatedTo);
        return turnEndedAfter(current, (event) => event.type === "user.message" && String(event.data?.content).includes(token))
          ? current : null;
      }, 120_000);
      return {
        replacementSession: rotatedTo,
        ...(replied(list, token) ? {} : { warning: "replacement reply did not contain the token" }),
      };
    });
    ok = true;
  } catch {
    ok = false;
  } finally {
    clearInterval(trustTimer);
    try {
      await tmux("capture-pane", "-p", "-t", name).then(({ stdout }) => writeFile(join(dir, "final-pane.txt"), stdout));
    } catch {
      // The pane may already be gone.
    }
    // Copilot writes its shutdown event after the pane dies, so cleanup waits
    // for the pane processes to exit or it races that final write.
    const panePids = await tmux("list-panes", "-a", "-F", "#{pane_pid}")
      .then(({ stdout }) => stdout.split("\n").map(Number).filter((pid) => pid > 0))
      .then(descendantsOf)
      .catch(() => []);
    await tmux("kill-server").catch(() => {});
    const alive = (pid) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch (error) {
        return error?.code === "EPERM";
      }
    };
    for (let waited = 0; waited < 20_000 && panePids.some(alive); waited += 500) await sleep(500);
    await note(`live: ${ok ? "pass" : "FAIL"}; evidence in ${dir}`);
  }

  if (ok) {
    await sleep(1_000);
    const { stdout: controlRoot } = await node("extensions/session-control/storage-root.mjs", []).catch(() => ({ stdout: "" }));
    const instancesDir = join(controlRoot.trim(), "instances");
    for (const id of sessions) {
      await rm(join(stateRoot, id), { recursive: true, force: true });
      if (controlRoot.trim() && existsSync(instancesDir)) {
        for (const file of await readdir(instancesDir)) {
          if (file.startsWith(`${id}-`)) await rm(join(instancesDir, file), { force: true });
        }
      }
    }
    await rm(workdir, { recursive: true, force: true });
    if (rotationLog && rotationLog !== rotateLog) await rm(rotationLog, { force: true });
    if (!runDir) await rm(dir, { recursive: true, force: true });
  }
  return { ok, sessionId, replacementSession: rotatedTo, model, dir: ok && !runDir ? undefined : dir, steps };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (flag) => {
    const index = args.indexOf(flag);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const result = await runLive({ model: option("--model") ?? DEFAULT_MODEL, log: (line) => console.error(line) });
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.ok ? 0 : 1;
}
