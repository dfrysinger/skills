import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import {
  clearGoal,
  readGoalState,
  resolveGoalStatePath,
  setGoal,
  updateGoalStatus,
  validateObjective,
} from "./agy-goal.mjs";
import { evaluateStopHook } from "./agy-goal-hook.mjs";

describe("agy-goal", () => {
  it("rejects empty, placeholder, slash-command, and permission-escalation objectives", () => {
    assert.throws(() => validateObjective(""), /non-empty/);
    assert.throws(() => validateObjective("   \n  "), /non-empty/);
    assert.throws(() => validateObjective("Finish <SLOT> work"), /placeholder/);
    assert.throws(() => validateObjective("/goal finish this"), /slash command/);
    assert.throws(() => validateObjective("run /allow-all now"), /slash command/);
    assert.throws(
      () => validateObjective("run with --dangerously-skip-permissions"),
      /permission-escalation/,
    );
  });

  it("resolves state path inside Antigravity brain scratch directory when env is set", () => {
    const path = resolveGoalStatePath({
      env: {
        ANTIGRAVITY_APP_DATA_DIR: "/tmp/agy-app",
        ANTIGRAVITY_CONVERSATION_ID: "conv-123",
      },
    });
    assert.equal(path, "/tmp/agy-app/brain/conv-123/scratch/unattended-goal.json");
  });

  it("persists active goal, enforces continuation in Stop hook, and allows stop once paused or completed", async () => {
    const root = await mkdtemp(join(tmpdir(), "agy-goal-test-"));
    try {
      const artifactDirectoryPath = join(root, "brain", "conv-42");
      const env = {
        ANTIGRAVITY_APP_DATA_DIR: root,
        ANTIGRAVITY_CONVERSATION_ID: "conv-42",
      };

      const created = await setGoal({
        objective: "Ship agy support and verify all test suites pass",
        planPath: "/repo/plan.md",
        maxContinuations: 2,
        env,
      });
      assert.equal(created.state.status, "active");
      assert.equal(created.state.continuations, 0);

      // First normal idle stop -> continue (1/2)
      const first = await evaluateStopHook(
        {
          conversationId: "conv-42",
          artifactDirectoryPath,
          terminationReason: "NO_TOOL_CALL",
          fullyIdle: true,
        },
        { env },
      );
      assert.equal(first.decision, "continue");
      assert.match(first.reason, /1\/2/);
      assert.match(first.reason, /\/repo\/plan\.md/);

      // While background tasks or schedules are active (fullyIdle: false) -> allow reactive wakeup
      const waiting = await evaluateStopHook(
        {
          conversationId: "conv-42",
          artifactDirectoryPath,
          terminationReason: "NO_TOOL_CALL",
          fullyIdle: false,
        },
        { env },
      );
      assert.deepEqual(waiting, {});

      // User cancel or error -> always allow stop
      const canceled = await evaluateStopHook(
        {
          conversationId: "conv-42",
          artifactDirectoryPath,
          terminationReason: "USER_CANCELED",
          fullyIdle: true,
        },
        { env },
      );
      assert.deepEqual(canceled, {});

      // Second idle stop -> continue (2/2)
      const second = await evaluateStopHook(
        {
          conversationId: "conv-42",
          artifactDirectoryPath,
          terminationReason: "NO_TOOL_CALL",
          fullyIdle: true,
        },
        { env },
      );
      assert.equal(second.decision, "continue");
      assert.match(second.reason, /2\/2/);

      // Third idle stop hits safety cap -> pauses and allows stop
      const capped = await evaluateStopHook(
        {
          conversationId: "conv-42",
          artifactDirectoryPath,
          terminationReason: "NO_TOOL_CALL",
          fullyIdle: true,
        },
        { env },
      );
      assert.deepEqual(capped, {});
      const afterCap = await readGoalState(created.filePath);
      assert.equal(afterCap.status, "paused");
      assert.equal(afterCap.pauseReason, "max_continuations_reached");

      // Resume resets counter; complete lets stop pass cleanly
      const resumed = await updateGoalStatus({ status: "active", resetContinuations: true, env });
      assert.equal(resumed.state.continuations, 0);
      await updateGoalStatus({ status: "completed", note: "all tests green", env });
      const afterComplete = await evaluateStopHook(
        {
          conversationId: "conv-42",
          artifactDirectoryPath,
          terminationReason: "NO_TOOL_CALL",
          fullyIdle: true,
        },
        { env },
      );
      assert.deepEqual(afterComplete, {});

      await clearGoal({ env });
      assert.equal(await readGoalState(created.filePath), null);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
