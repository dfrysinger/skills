import assert from "node:assert/strict";
import test from "node:test";

import { CONTINUATION, createSelfCompact } from "./tool.mjs";

const brief =
  "Keep: plan at /tmp/plan.md\n\nDrop: tool output\n\nAfter compaction: run the tests; do not compact again.";

function fakeSession({ queued = true, sendError } = {}) {
  const calls = [];
  return {
    calls,
    rpc: {
      commands: {
        async enqueue(params) {
          calls.push(["enqueue", params]);
          await new Promise((resolve) => setImmediate(resolve));
          return { queued };
        },
      },
    },
    async send(params) {
      calls.push(["send", params]);
      if (sendError) throw new Error(sendError);
      return "message-id";
    },
  };
}

function setup(options) {
  const session = fakeSession(options);
  const { tool, onEvent } = createSelfCompact(() => session);
  return { session, call: (args) => tool.handler(args), onEvent };
}

test("queues /compact with the brief, then the continuation", async () => {
  const { session, call } = setup();
  const result = await call({ brief });
  assert.match(result, /End the turn now/);
  assert.equal(session.calls.length, 2);
  const [[kind, compact], [sendKind, send]] = session.calls;
  assert.equal(kind, "enqueue");
  assert.match(compact.command, /^\/compact /);
  assert.ok(compact.command.endsWith(brief));
  assert.equal(sendKind, "send");
  assert.deepEqual(send, { prompt: CONTINUATION, mode: "enqueue" });
});

test("rejects a missing brief and treats the old prepare action as a no-op", async () => {
  const { session, call } = setup();
  assert.equal((await call({})).resultType, "failure");
  assert.equal((await call({ brief: "  " })).resultType, "failure");
  assert.match(await call({ action: "prepare" }), /No preparation is needed/);
  assert.equal(session.calls.length, 0);
});

test("fails without a continuation when the session cannot queue commands", async () => {
  const { session, call } = setup({ queued: false });
  const result = await call({ brief });
  assert.equal(result.resultType, "failure");
  assert.match(result.textResultForLlm, /could not be queued/);
  assert.deepEqual(session.calls.map(([kind]) => kind), ["enqueue"]);
  await call({ brief });
  assert.equal(session.calls.length, 2, "a failed enqueue releases the guard");
});

test("reports a queued compaction when only the continuation fails", async () => {
  const { call, onEvent } = setup({ sendError: "connection closed" });
  const result = await call({ brief });
  assert.equal(result.resultType, "failure");
  assert.match(result.textResultForLlm, /Compaction is queued.*connection closed/);
  assert.match(await call({ brief }), /already queued/);
  onEvent({ type: "session.compaction_complete", data: { success: true } });
  assert.equal((await call({ brief })).resultType, "failure");
});

test("a user message queued ahead of /compact keeps the guard", async () => {
  const { session, call, onEvent } = setup();
  await call({ brief });
  onEvent({ type: "user.message", data: { content: "earlier queued prompt", delivery: "queued" } });
  assert.match(await call({ brief }), /already queued/);
  assert.equal(session.calls.filter(([kind]) => kind === "enqueue").length, 1);
});

test("parallel calls in one response queue a single compaction", async () => {
  const { session, call } = setup();
  const results = await Promise.all([call({ brief }), call({ brief })]);
  assert.equal(session.calls.filter(([kind]) => kind === "enqueue").length, 1);
  assert.ok(results.some((r) => /already queued/.test(r)));
});

test("the continuation starts the guard even when no compaction completion arrives", async () => {
  const { call, onEvent } = setup();
  await call({ brief });
  onEvent({ type: "user.message", data: { content: CONTINUATION } });
  assert.equal((await call({ brief })).resultType, "failure");
  onEvent({ type: "session.idle", data: {} });
  assert.match(await call({ brief }), /End the turn now/);
});

test("refuses a second compaction until the resumed turn ends", async () => {
  const { session, call, onEvent } = setup();
  await call({ brief });
  assert.match(await call({ brief }), /already queued/);

  onEvent({ type: "session.compaction_complete", data: { success: true } });
  onEvent({ type: "session.idle", data: {} });
  onEvent({ type: "user.message", data: { content: "", source: "memory" } });
  onEvent({ type: "user.message", data: { content: CONTINUATION, delivery: "queued" } });
  onEvent({ type: "user.message", data: { content: "check mailbox", delivery: "steering" } });
  onEvent({ type: "session.idle", agentId: "subagent-1", data: {} });
  assert.equal((await call({ brief })).resultType, "failure");

  onEvent({ type: "session.idle", data: {} });
  await call({ brief });
  assert.equal(session.calls.filter(([kind]) => kind === "enqueue").length, 2);
});

test("a new user or autopilot turn also ends the guard", async () => {
  for (const data of [
    { content: "next task", delivery: "idle" },
    { content: "", source: "autopilot", delivery: "idle" },
  ]) {
    const { call, onEvent } = setup();
    await call({ brief });
    onEvent({ type: "session.compaction_complete", data: { success: true } });
    onEvent({ type: "user.message", data: { content: CONTINUATION, delivery: "queued" } });
    onEvent({ type: "user.message", data });
    assert.match(await call({ brief }), /End the turn now/);
  }
});
