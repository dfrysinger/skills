import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { failureSignature, liveDecision, notificationFor, runCanary } from "./canary.mjs";

const passingLive = { ok: true, steps: [{ step: "start", ok: true }] };
const failingLive = {
  ok: false,
  dir: "/tmp/evidence",
  steps: [
    { step: "start", ok: true },
    { step: "send", ok: false, error: "timed out" },
  ],
};

test("live test runs once per version, with one retry on a later day", () => {
  const now = "2026-01-02T09:00:00.000Z";
  assert.equal(liveDecision({}, "1.0.1", now).run, true);
  assert.equal(liveDecision({ live: { version: "1.0.1", ok: true } }, "1.0.1", now).run, false);
  assert.equal(liveDecision({ live: { version: "1.0.1", ok: true } }, "1.0.2", now).run, true);
  const failedToday = { live: { version: "1.0.1", ok: false, attempts: 1, at: "2026-01-02T01:00:00.000Z" } };
  assert.equal(liveDecision(failedToday, "1.0.1", now).run, false);
  const failedYesterday = { live: { ...failedToday.live, at: "2026-01-01T09:00:00.000Z" } };
  assert.equal(liveDecision(failedYesterday, "1.0.1", now).run, true);
  const failedTwice = { live: { ...failedYesterday.live, attempts: 2 } };
  assert.equal(liveDecision(failedTwice, "1.0.1", now).run, false);
  assert.equal(liveDecision(failedTwice, "1.0.1", now, { force: true }).run, true);
  assert.equal(liveDecision({}, "1.0.1", now, { contractOk: false }).run, false);
  assert.equal(liveDecision({}, "1.0.1", now, { skip: true, force: true }).run, false);
});

test("notifies when problems appear or change and when they clear, not when they repeat", () => {
  const signature = failureSignature({ contract: { ok: false, failures: ["b", "a"] }, live: failingLive });
  assert.equal(signature, "contract: a\ncontract: b\nlive: send: timed out");
  assert.match(notificationFor("", signature, "1.0.1").summary, /failed/);
  assert.equal(notificationFor(signature, signature, "1.0.1"), null);
  assert.match(notificationFor(signature, "", "1.0.1").summary, /recovered/);
  assert.equal(notificationFor("", "", "1.0.1"), null);
});

async function withHome(body) {
  const home = await mkdtemp(join(tmpdir(), "extension-canary-"));
  try {
    await body(home);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}

function harness(home, { contract, live, days }) {
  const sent = [];
  let delivered = true;
  let liveRuns = 0;
  let clock = 0;
  const run = (options = {}) =>
    runCanary({
      home,
      now: () => {
        const tick = clock++;
        return `${days[Math.min(tick >> 1, days.length - 1)]}T09:00:${String(tick).padStart(2, "0")}.000Z`;
      },
      contractRunner: async () => contract(),
      liveRunner: async () => {
        liveRuns += 1;
        return live();
      },
      notifier: async (message) => {
        sent.push(message.summary);
        return delivered;
      },
      log: () => {},
      ...options,
    });
  return { run, sent, liveRuns: () => liveRuns, deliver: (value) => { delivered = value; } };
}

test("a persistent live failure is reported once, retried once, then left until the version changes", async () => {
  await withHome(async (home) => {
    let version = "1.0.1";
    const h = harness(home, {
      contract: () => ({ ok: true, version, failures: [] }),
      live: () => failingLive,
      days: ["2026-01-01", "2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04"],
    });
    assert.equal((await h.run()).ok, false);
    assert.equal((await h.run()).ok, false);
    assert.equal(h.liveRuns(), 1, "a same-day rerun does not repeat the live test");
    await h.run();
    assert.equal(h.liveRuns(), 2, "the next day retries once");
    const later = await h.run();
    assert.equal(h.liveRuns(), 2, "after two failures the live test waits for a new version");
    assert.equal(later.ok, false, "the carried failure still counts against health");
    assert.deepEqual(h.sent, ["Extension canary failed on Copilot CLI 1.0.1"], "a repeated failure notifies once");
    version = "1.0.2";
    await h.run();
    assert.equal(h.liveRuns(), 3, "a new version runs the live test again");
    const runs = await readdir(join(home, "runs"));
    assert.equal(runs.length, 5);
  });
});

test("recovery is announced once and a passing contract plus live test is healthy", async () => {
  await withHome(async (home) => {
    let contractOk = false;
    const h = harness(home, {
      contract: () => ({ ok: contractOk, version: "1.0.1", failures: contractOk ? [] : ["launch flag --name is no longer accepted"] }),
      live: () => passingLive,
      days: ["2026-01-01"],
    });
    const failed = await h.run();
    assert.equal(failed.ok, false);
    assert.equal(h.liveRuns(), 0, "a failing contract skips the paid live test");
    contractOk = true;
    assert.equal((await h.run()).ok, true);
    assert.equal(h.liveRuns(), 1);
    assert.equal((await h.run()).ok, true);
    assert.equal(h.liveRuns(), 1);
    assert.deepEqual(h.sent, [
      "Extension canary failed on Copilot CLI 1.0.1",
      "Extension canary recovered on Copilot CLI 1.0.1",
    ]);
    const state = JSON.parse(await readFile(join(home, "state.json"), "utf8"));
    assert.equal(state.live.ok, true);
    assert.equal(state.notifiedSignature, "");
  });
});

test("a contract runner error is reported as a failure instead of crashing", async () => {
  await withHome(async (home) => {
    const h = harness(home, {
      contract: () => {
        throw new Error("copilot not found");
      },
      live: () => passingLive,
      days: ["2026-01-01"],
    });
    const result = await h.run();
    assert.equal(result.ok, false);
    assert.match(result.signature, /could not run: copilot not found/);
    assert.equal(h.liveRuns(), 0);
  });
});

test("an alert that was suppressed or not delivered is sent on the next run", async () => {
  await withHome(async (home) => {
    const h = harness(home, {
      contract: () => ({ ok: false, version: "1.0.1", failures: ["launch flag --name is no longer accepted"] }),
      live: () => passingLive,
      days: ["2026-01-01"],
    });
    assert.equal((await h.run({ notifyChanges: false })).notified, false);
    assert.deepEqual(h.sent, []);
    h.deliver(false);
    assert.equal((await h.run()).notified, false);
    h.deliver(true);
    assert.equal((await h.run()).notified, true);
    assert.equal((await h.run()).notified, false);
    assert.equal(h.sent.length, 2, "a failed delivery and a delivered alert, then quiet");
  });
});

test("a lock held by a running process skips the run and a stale lock is reclaimed", async () => {
  await withHome(async (home) => {
    const h = harness(home, {
      contract: () => ({ ok: true, version: "1.0.1", failures: [] }),
      live: () => passingLive,
      days: ["2026-01-01"],
    });
    await writeFile(join(home, "lock"), `${process.pid}\n`);
    assert.equal((await h.run()).skipped, true);
    await writeFile(join(home, "lock"), "2147483646\n");
    assert.equal((await h.run()).ok, true);
    assert.deepEqual((await readdir(home)).filter((file) => file.startsWith("lock")), []);
  });
});
