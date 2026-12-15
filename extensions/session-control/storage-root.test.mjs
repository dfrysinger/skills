import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  SESSION_CONTROL_DIR_ENV,
  emitSessionControlDeprecation,
  resolveSessionControlRoot,
} from "./storage-root.mjs";

const home = join("test", "home");
const legacyRoot = join(home, ".copilot", "session-inbox");
const defaultRoot = join(home, ".copilot", "session-control");

test("explicit session-control root overrides every other root", () => {
  const selection = resolveSessionControlRoot({
    env: { [SESSION_CONTROL_DIR_ENV]: "/explicit/control" },
    home,
    exists: () => true,
  });

  assert.deepEqual(selection, {
    root: "/explicit/control",
    source: "explicit",
  });
});

test("COPILOT_SESSION_INBOX_DIR no longer selects a root", () => {
  const selection = resolveSessionControlRoot({
    env: { COPILOT_SESSION_INBOX_DIR: "/explicit/inbox" },
    home,
    exists: () => false,
  });

  assert.deepEqual(selection, {
    root: defaultRoot,
    source: "default",
  });
});

test("explicit roots must be non-empty absolute paths", () => {
  for (const value of ["", "relative/root"]) {
    assert.throws(
      () =>
        resolveSessionControlRoot({
          env: { [SESSION_CONTROL_DIR_ENV]: value },
          home,
          exists: () => false,
        }),
      new RegExp(`${SESSION_CONTROL_DIR_ENV} must be a non-empty absolute path`),
    );
  }
});

test("existing legacy default root remains authoritative", () => {
  const selection = resolveSessionControlRoot({
    env: {},
    home,
    exists: (path) => path === legacyRoot,
  });

  assert.equal(selection.root, legacyRoot);
  assert.equal(selection.source, "deprecated-default");
  assert.match(selection.deprecation, /deprecated/);
});

test("legacy default root wins when both default roots exist", () => {
  const observed = [];
  const selection = resolveSessionControlRoot({
    env: {},
    home,
    exists: (path) => {
      observed.push(path);
      return path === legacyRoot || path === defaultRoot;
    },
  });

  assert.equal(selection.root, legacyRoot);
  assert.deepEqual(observed, [legacyRoot]);
});

test("new default root is selected when no higher-precedence root exists", () => {
  const selection = resolveSessionControlRoot({
    env: {},
    home,
    exists: () => false,
  });

  assert.deepEqual(selection, {
    root: defaultRoot,
    source: "default",
  });
});

test("deprecated selections emit diagnostics without changing the root", () => {
  const selection = resolveSessionControlRoot({
    env: {},
    home,
    exists: (path) => path === legacyRoot,
  });
  const messages = [];

  emitSessionControlDeprecation(selection, (message) => messages.push(message));

  assert.equal(selection.root, legacyRoot);
  assert.deepEqual(messages, [
    `session-control: using deprecated session-control storage root ${legacyRoot}; remove or rename it only after shared requests are drained`,
  ]);
});

test("non-deprecated selections do not emit diagnostics", () => {
  const messages = [];

  emitSessionControlDeprecation(
    { root: defaultRoot, source: "default" },
    (message) => messages.push(message),
  );

  assert.deepEqual(messages, []);
});

test("legacy symlink entry remains authoritative when its target is unavailable", async () => {
  const root = await mkdtemp(join(tmpdir(), "session-control-root-"));
  try {
    const testHome = join(root, "home");
    const copilotHome = join(testHome, ".copilot");
    await mkdir(copilotHome, { recursive: true });
    await symlink(join(root, "missing-target"), join(copilotHome, "session-inbox"));

    const selection = resolveSessionControlRoot({ env: {}, home: testHome });

    assert.equal(selection.source, "deprecated-default");
    assert.equal(selection.root, join(copilotHome, "session-inbox"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("CLI works through a symlink and keeps diagnostics off stdout", async () => {
  const root = await mkdtemp(join(tmpdir(), "session-control-cli-"));
  try {
    const cli = join(root, "storage-root.mjs");
    const testHome = join(root, "home");
    const selectedRoot = join(testHome, ".copilot", "session-inbox");
    await mkdir(selectedRoot, { recursive: true });
    await symlink(fileURLToPath(new URL("./storage-root.mjs", import.meta.url)), cli);

    const result = spawnSync(process.execPath, [cli], {
      encoding: "utf8",
      env: Object.fromEntries(
        Object.entries({
          ...process.env,
          HOME: testHome,
          [SESSION_CONTROL_DIR_ENV]: undefined,
        }).filter(([, value]) => value !== undefined),
      ),
    });

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, `${selectedRoot}\n`);
    assert.match(result.stderr, /deprecated session-control storage root/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
