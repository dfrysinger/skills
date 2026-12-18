import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import {
  AgyEnvironmentError,
  agySessionGeneration,
  createAgyWakeupAdapter,
  readAgyEnvironment,
} from "./agy-mailbox-adapter.mjs";
import {
  handleSessionStart,
  handleStop,
  launchAgyWatcher,
  recordWorkspaceConversation,
} from "./agy-mailbox-hook.mjs";
import { runAgyWatcher, startDetachedAgyWatcher } from "./agy-mailbox-watcher.mjs";
import { createMailbox } from "./mailbox-core.mjs";

const BASE_ENV = {
  MAILBOX_SELF_ADDRESS: "agy:alpha",
  ANTIGRAVITY_LS_ADDRESS: "localhost:5387",
  ANTIGRAVITY_CSRF_TOKEN: "secret-csrf-token-value",
  ANTIGRAVITY_CONVERSATION_ID: "conv-abc-123",
  ANTIGRAVITY_AGENTAPI_EXE: "/usr/local/bin/agy",
};

describe("agy-mailbox-adapter", () => {
  it("validates environment without leaking secret values", () => {
    const parsed = readAgyEnvironment(BASE_ENV);
    assert.equal(parsed.address, "agy:alpha");
    assert.equal(parsed.name, "alpha");
    assert.equal(parsed.lsAddress, "localhost:5387");
    assert.equal(parsed.conversationId, "conv-abc-123");
    assert.equal(parsed.agentapiExe, "/usr/local/bin/agy");

    assert.throws(
      () => readAgyEnvironment({ ...BASE_ENV, ANTIGRAVITY_CSRF_TOKEN: "" }),
      (err) => err instanceof AgyEnvironmentError && /ANTIGRAVITY_CSRF_TOKEN/.test(err.message),
    );
    assert.throws(
      () => readAgyEnvironment({ ...BASE_ENV, MAILBOX_SELF_ADDRESS: "claude:alpha" }),
      /local agy:<name>/,
    );
    assert.throws(
      () => readAgyEnvironment({ ...BASE_ENV, MAILBOX_SELF_ADDRESS: "agy:alpha@mac" }),
      /local agy:<name>/,
    );
  });

  it("delivers mailbox wakeups via agy agentapi send-message with CSRF token only in env", async () => {
    const calls = [];
    const adapter = createAgyWakeupAdapter({
      address: "agy:alpha",
      lsAddress: BASE_ENV.ANTIGRAVITY_LS_ADDRESS,
      csrfToken: BASE_ENV.ANTIGRAVITY_CSRF_TOKEN,
      conversationId: BASE_ENV.ANTIGRAVITY_CONVERSATION_ID,
      agentapiExe: BASE_ENV.ANTIGRAVITY_AGENTAPI_EXE,
      checkAlive: async () => true,
      execFile: async (cmd, args, opts) => {
        calls.push({ cmd, args, env: opts.env });
        return { stdout: "", stderr: "" };
      },
    });

    const outcome = await adapter.wake({
      provider: "agy",
      address: "agy:alpha",
      prompt: "check mailbox; skip if empty [mb:001]",
    });
    assert.equal(outcome.outcome, "submitted");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].cmd, "/usr/local/bin/agy");
    assert.deepEqual(calls[0].args.slice(0, 5), [
      "agentapi",
      "send-message",
      "--title",
      "Mailbox",
      "conv-abc-123",
    ]);
    assert.match(calls[0].args[5], /check mailbox; skip if empty \[mb:001\]/);
    assert.match(calls[0].args[5], /agy:alpha/);
    // Secret must never appear in argv
    assert.equal(calls[0].args.join(" ").includes(BASE_ENV.ANTIGRAVITY_CSRF_TOKEN), false);
    // Secret is passed exclusively in env
    assert.equal(calls[0].env.ANTIGRAVITY_CSRF_TOKEN, BASE_ENV.ANTIGRAVITY_CSRF_TOKEN);
    assert.equal(calls[0].env.ANTIGRAVITY_LS_ADDRESS, BASE_ENV.ANTIGRAVITY_LS_ADDRESS);
  });

  it("releases watcher cleanly when Language Server is unreachable", async () => {
    const adapter = createAgyWakeupAdapter({
      address: "agy:alpha",
      lsAddress: BASE_ENV.ANTIGRAVITY_LS_ADDRESS,
      csrfToken: BASE_ENV.ANTIGRAVITY_CSRF_TOKEN,
      conversationId: BASE_ENV.ANTIGRAVITY_CONVERSATION_ID,
      checkAlive: async () => false,
    });
    const outcome = await adapter.wake({
      provider: "agy",
      address: "agy:alpha",
      prompt: "check mailbox; skip if empty",
    });
    assert.equal(outcome.outcome, "deferred");
    assert.equal(outcome.releaseWatcher, true);
  });

  it("never leaks CSRF token on send-message failure", async () => {
    const adapter = createAgyWakeupAdapter({
      address: "agy:alpha",
      lsAddress: BASE_ENV.ANTIGRAVITY_LS_ADDRESS,
      csrfToken: BASE_ENV.ANTIGRAVITY_CSRF_TOKEN,
      conversationId: BASE_ENV.ANTIGRAVITY_CONVERSATION_ID,
      checkAlive: async () => true,
      execFile: async () => {
        const err = new Error(`boom ${BASE_ENV.ANTIGRAVITY_CSRF_TOKEN}`);
        err.code = "EPERM";
        err.stderr = `token=${BASE_ENV.ANTIGRAVITY_CSRF_TOKEN}`;
        throw err;
      },
    });
    const outcome = await adapter.wake({
      provider: "agy",
      address: "agy:alpha",
      prompt: "check mailbox; skip if empty",
    });
    assert.equal(outcome.outcome, "deferred");
    assert.equal(outcome.detail.includes(BASE_ENV.ANTIGRAVITY_CSRF_TOKEN), false);
    assert.match(outcome.detail, /EPERM/);
  });

  it("watches local agy mailbox and delivers wakeup when envelope arrives", async () => {
    const root = await mkdtemp(join(tmpdir(), "agy-watcher-test-"));
    try {
      const mailboxRoot = join(root, "mailbox");
      const stateRoot = join(root, "state");
      const senderBox = createMailbox({
        mailboxRoot,
        remoteMailboxRoot: null,
        stateRoot,
        machineName: null,
        terminalPokeCli: null,
      });
      await senderBox.send({
        recipient: "agy:alpha",
        sender: "claude:bravo",
        summary: "handoff ready",
        message: "please review",
        wake: false,
      });

      const delivered = [];
      const controller = new AbortController();
      const watcherPromise = runAgyWatcher({
        env: BASE_ENV,
        signal: controller.signal,
        intervalMs: 100,
        livenessMs: 200,
        checkAlive: async () => true,
        createMailbox: (opts) =>
          createMailbox({
            mailboxRoot,
            remoteMailboxRoot: null,
            stateRoot,
            machineName: null,
            ...opts,
          }),
        adapterOptions: {
          execFile: async (_cmd, args) => {
            delivered.push(args);
            controller.abort();
            return { stdout: "", stderr: "" };
          },
        },
      });

      const res = await watcherPromise;
      assert.equal(res.started, true);
      assert.equal(
        res.generation,
        agySessionGeneration(BASE_ENV.ANTIGRAVITY_LS_ADDRESS, BASE_ENV.ANTIGRAVITY_CONVERSATION_ID),
      );
      assert.equal(delivered.length, 1);
      assert.match(delivered[0][5], /check mailbox; skip if empty/);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("SessionStart hook records workspace conversation, launches watcher, and surfaces pending mail", async () => {
    const root = await mkdtemp(join(tmpdir(), "agy-hook-test-"));
    try {
      const mailboxRoot = join(root, "mailbox");
      const stateRoot = join(root, "state");
      const xdgStateHome = join(root, "xdg-state");
      const workspace = join(root, "agent-alpha");
      const env = { ...BASE_ENV, XDG_STATE_HOME: xdgStateHome };

      const box = createMailbox({
        mailboxRoot,
        remoteMailboxRoot: null,
        stateRoot,
        machineName: null,
        terminalPokeCli: null,
      });
      await box.send({
        recipient: "agy:alpha",
        sender: "copilot:juliett",
        summary: "check this",
        message: "hello agy",
        wake: false,
      });

      const spawned = [];
      const sessionStartOut = await handleSessionStart(
        { conversationId: "conv-abc-123", cwd: workspace },
        {
          env,
          spawnProcess: (cmd, args, opts) => {
            spawned.push({ cmd, args, opts });
            return { pid: 9999, unref() {}, on() {} };
          },
          createMailbox: () => box,
        },
      );
      assert.equal(spawned.length, 1);
      assert.equal(spawned[0].opts.detached, true);
      assert.equal(spawned[0].args.join(" ").includes(BASE_ENV.ANTIGRAVITY_CSRF_TOKEN), false);
      assert.equal(sessionStartOut.injectSteps.length, 1);
      assert.match(
        sessionStartOut.injectSteps[0].systemMessage.systemMessage,
        /1 unread mailbox envelope\(s\) for agy:alpha/,
      );

      // Verify Stop hook surfaces pending mail when going idle, and yields when continuationActive
      const stopOut = await handleStop(
        { terminationReason: "NO_TOOL_CALL", fullyIdle: true, continuationActive: false },
        { env, createMailbox: () => box },
      );
      assert.equal(stopOut.decision, "continue");
      assert.match(stopOut.reason, /1 pending mailbox envelope\(s\) for agy:alpha/);

      const stopWhileContinuing = await handleStop(
        { terminationReason: "NO_TOOL_CALL", fullyIdle: true, continuationActive: true },
        { env, createMailbox: () => box },
      );
      assert.deepEqual(stopWhileContinuing, {});

      // Verify recorded workspace session file
      const recordedPath = await recordWorkspaceConversation({
        cwd: workspace,
        conversationId: "conv-xyz-999",
        env,
      });
      const recorded = JSON.parse(await readFile(recordedPath, "utf8"));
      assert.equal(recorded.conversationId, "conv-xyz-999");

      // Launch helper returns started: false cleanly when env is incomplete
      const skipped = launchAgyWatcher({ env: { MAILBOX_SELF_ADDRESS: "agy:alpha" } });
      assert.equal(skipped.started, false);

      // When SessionStart runs without LS env (as in agy CLI hooks), it records
      // the workspace conversation and injects a one-time watcher bootstrap hint.
      const noLsStart = await handleSessionStart(
        { conversationId: "conv-no-ls-456", cwd: workspace },
        {
          env: { MAILBOX_SELF_ADDRESS: "agy:alpha", XDG_STATE_HOME: xdgStateHome },
          createMailbox: () => box,
        },
      );
      assert.equal(noLsStart.injectSteps.length, 2);
      assert.match(
        noLsStart.injectSteps[0].systemMessage.systemMessage,
        /agy-mailbox-watcher\.mjs" --start/,
      );
      assert.match(
        noLsStart.injectSteps[1].systemMessage.systemMessage,
        /1 unread mailbox envelope\(s\) for agy:alpha/,
      );

      // startDetachedAgyWatcher validates env, checks LS health, and spawns detached without secret args
      const detachedCalls = [];
      const detachedRes = await startDetachedAgyWatcher({
        env: BASE_ENV,
        checkAlive: async () => true,
        spawnProcess: (cmd, args, opts) => {
          detachedCalls.push({ cmd, args, opts });
          return { pid: 4242, unref() {}, on() {} };
        },
      });
      assert.equal(detachedRes.started, true);
      assert.equal(detachedRes.pid, 4242);
      assert.equal(detachedCalls.length, 1);
      assert.equal(detachedCalls[0].opts.detached, true);
      assert.equal(detachedCalls[0].args.join(" ").includes(BASE_ENV.ANTIGRAVITY_CSRF_TOKEN), false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
