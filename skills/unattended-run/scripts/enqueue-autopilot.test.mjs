import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const enqueueCli = join(scriptDirectory, "enqueue-autopilot.mjs");

const mockRequestSource = `
import { readFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
writeFileSync(process.env.MOCK_ARGS, JSON.stringify(args));
if (process.env.MOCK_MODE === "mutate-source") {
  writeFileSync(process.env.MOCK_SOURCE, "/allow-all");
}
const prompt = readFileSync(args[args.indexOf("--prompt-file") + 1]);
writeFileSync(process.env.MOCK_PROMPT, prompt);
console.log("receipt: /mock/session-control/request-1.json");
if (process.env.MOCK_MODE === "fail") {
  console.error("recipient rejected request");
  process.exit(Number(process.env.MOCK_EXIT_CODE ?? "1"));
}
`;

async function runProcess(args, env) {
  const child = spawn(process.execPath, [enqueueCli, ...args], {
    env: { ...process.env, ...env },
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => {
    stdout += chunk;
  });
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  return await new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

async function withCase(
  {
    mode = "success",
    objective = "finish the objective",
    targetFlag = "--target-session",
    target = "session-1",
    timeout,
    exitCode,
    extraArgs = [],
    requestCli,
  } = {},
  check,
) {
  const root = await mkdtemp(join(tmpdir(), "autopilot-enqueue-test-"));
  try {
    const objectiveFile = join(root, "objective files", "goal.txt");
    const mockRequest = join(root, "request.mjs");
    const argsPath = join(root, "request-args.json");
    const promptPath = join(root, "request-prompt.txt");
    await mkdir(dirname(objectiveFile), { recursive: true });
    await writeFile(objectiveFile, objective);
    await writeFile(mockRequest, mockRequestSource);
    const run = await runProcess([targetFlag, target, objectiveFile, ...extraArgs], {
      SESSION_CONTROL_REQUEST_CLI: requestCli?.(root) ?? mockRequest,
      MOCK_ARGS: argsPath,
      MOCK_PROMPT: promptPath,
      MOCK_MODE: mode,
      MOCK_SOURCE: objectiveFile,
      ...(timeout === undefined
        ? {}
        : { AUTOPILOT_HANDOFF_TIMEOUT_SECONDS: timeout }),
      ...(exitCode === undefined ? {} : { MOCK_EXIT_CODE: String(exitCode) }),
    });
    await check({
      run,
      objectiveFile,
      args: async () => JSON.parse(await readFile(argsPath, "utf8")),
      prompt: () => readFile(promptPath),
      assertNotInvoked: () =>
        assert.rejects(access(argsPath), (error) => error?.code === "ENOENT"),
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("forwards the objective snapshot and passes through success", async (t) => {
  for (const [targetFlag, target] of [
    ["--target-session", "session\\with spaces"],
    ["--target-tmux", "whisky"],
  ]) {
    await t.test(targetFlag, () =>
      withCase(
        { targetFlag, target, objective: "line one\r\nline two\n\n" },
        async ({ run, args, prompt }) => {
          assert.equal(run.code, 0, run.stderr);
          assert.match(run.stdout, /receipt: \/mock\/session-control/);
          const forwarded = await args();
          assert.deepEqual(forwarded.slice(0, 4), [
            "autopilot",
            targetFlag,
            target,
            "--prompt-file",
          ]);
          assert.deepEqual(forwarded.slice(5), ["--timeout", "360"]);
          assert.deepEqual(await prompt(), Buffer.from("line one\r\nline two\n\n"));
        },
      ),
    );
  }
});

test("uses an immutable objective snapshot when the source changes", () =>
  withCase(
    { mode: "mutate-source", objective: "validated objective" },
    async ({ run, objectiveFile, prompt }) => {
      assert.equal(run.code, 0, run.stderr);
      assert.equal(await readFile(objectiveFile, "utf8"), "/allow-all");
      assert.equal((await prompt()).toString(), "validated objective");
    },
  ));

test("returns the request failure exit code", () =>
  withCase({ mode: "fail", exitCode: 23 }, async ({ run }) => {
    assert.equal(run.code, 23);
    assert.match(run.stderr, /recipient rejected request/);
    assert.match(run.stderr, /autopilot handoff failed with exit status 23/);
  }));

test("rejects invalid inputs before invoking session-control", async (t) => {
  const invalidCases = [
    { objective: "" },
    { objective: " \n\t" },
    { objective: "contains <SLOT>" },
    { objective: "/autopilot do it" },
    { objective: "  /goal do it" },
    { objective: "/allow-all" },
    { objective: "work\n  /allow-all now" },
    { targetFlag: "--target-name" },
    { target: "" },
    { extraArgs: ["unexpected"] },
    { timeout: "0" },
    { timeout: "361" },
    { timeout: "1.5" },
  ];
  for (const invalid of invalidCases) {
    await t.test(JSON.stringify(invalid), () =>
      withCase(invalid, async ({ run, assertNotInvoked }) => {
        assert.equal(run.code, 64, run.stderr);
        await assertNotInvoked();
      }),
    );
  }
});

test("reports a missing request helper", () =>
  withCase(
    { requestCli: (root) => join(root, "missing-request.mjs") },
    async ({ run, assertNotInvoked }) => {
      assert.equal(run.code, 2);
      assert.match(run.stderr, /request helper is unavailable/);
      await assertNotInvoked();
    },
  ));

test("contains no terminal-input fallback", async () => {
  for (const name of ["enqueue-autopilot.mjs", "enqueue-autopilot.sh"]) {
    assert.doesNotMatch(
      await readFile(join(scriptDirectory, name), "utf8"),
      /send-keys|capture-pane|paste-buffer|load-buffer/u,
    );
  }
});
