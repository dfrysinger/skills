import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

import {
  ROTATION_FLAGS,
  checkContract,
  collectExtensionUsage,
  extractSessionRpcMethods,
  flagAvailable,
  parseCliVersion,
  repoRoot,
} from "./contract.mjs";

const rpcDts = `
export declare function createServerRpc(connection: unknown): { ping: () => Promise<void> };
export declare function createSessionRpc(connection: MessageConnection, sessionId: string): {
    /** Sends now. */
    queue: {
        sendNow: (params: Omit<{ prompt: string }, "sessionId">) => Promise<{ id: string }>;
    };
    extensions: {
        reload: () => Promise<void>;
        nested?: {
            list: (params: { filter?: { name: string } }) => Promise<string[]>;
        };
    };
    abort: () => Promise<void>;
};
`;

const sdk = {
  rpcDts,
  eventsDts: 'export type A = { type: "session.idle" }; export type B = { type: "assistant.turn_end" };',
  extensionDts: " * import { approveAll } from \"@github/copilot-sdk/extension\";\nexport declare function joinSession(): Promise<Session>;",
  sessionDts: "export declare class Session {\n    send(options: SendOptions): Promise<string>;\n    on<T>(type: T): void;\n}",
  indexJs: 'connection.sendRequest("session.extensions.attach", {})',
};

test("parses the version from copilot --version output", () => {
  assert.equal(parseCliVersion("GitHub Copilot CLI 1.0.127.\n"), "1.0.127");
  assert.equal(parseCliVersion("1.2.3-beta.4"), "1.2.3-beta.4");
  assert.throws(() => parseCliVersion("no version"));
});

test("extracts nested session RPC methods without counting parameter shapes", () => {
  assert.deepEqual(
    [...extractSessionRpcMethods(rpcDts)].sort(),
    ["abort", "extensions.nested.list", "extensions.reload", "queue.sendNow"],
  );
});

test("reports each extension dependency the SDK no longer provides", () => {
  const usage = collectExtensionUsage([
    {
      path: "extensions/demo/extension.mjs",
      content: [
        'import { joinSession, approveAll } from "@github/copilot-sdk/extension";',
        "await session.rpc.queue.sendNow({ prompt });",
        "await session.rpc?.extensions?.reload();",
        "await session.rpc.mode.set({ mode });",
        'if (event.type === "session.idle") {}',
        'session.on("session.compaction_complete", handler);',
        'connection.sendRequest("session.extensions.attach", {});',
        'connection.sendRequest("session.gone", {});',
        'await session.send({ prompt, mode: "immediate" });',
        "// session.rpc.commented.out() is ignored",
      ].join("\n"),
    },
  ]);
  const result = checkContract({
    usage,
    sdk,
    help: "  --name <name>  Session name\n  --model <model>\n",
    cliMain: 'options.push("--new-session-id")',
    flags: ["--name", "--model", "--new-session-id", "--removed"],
  });
  assert.equal(result.ok, false);
  assert.deepEqual(result.failures.map((failure) => failure.split(" (used")[0]), [
    "session RPC method rpc.mode.set is missing",
    "session event session.compaction_complete is missing",
    "raw request session.gone is missing",
    "SDK export approveAll is missing from @github/copilot-sdk/extension",
    "launch flag --removed is no longer accepted",
  ]);
  assert.equal(result.checked.flags["--new-session-id"], "hidden");
  assert.equal(result.checked.flags["--name"], "visible");
});

test("flag lookup does not match a longer flag with the same prefix", () => {
  assert.equal(flagAvailable("--mode", "  --model <model>\n", ""), null);
  assert.equal(flagAvailable("-C", "  -C <dir>  Change directory\n", ""), "visible");
});

test("ROTATION_FLAGS matches the flags rotate.sh writes into its launcher", async () => {
  const script = await readFile(join(repoRoot, "skills/rotate-session/scripts/rotate.sh"), "utf8");
  const start = script.indexOf(`printf '%q' "$COPILOT_BIN"`);
  const end = script.indexOf('} >"$LAUNCHER"', start);
  assert.ok(start >= 0 && end > start, "rotate.sh launcher block not found");
  const flags = [...script.slice(start, end).matchAll(/\s(--[\w-]+|-[A-Z])(?=[= ])/g)].map((match) => match[1]);
  assert.deepEqual([...new Set(flags)].sort(), [...ROTATION_FLAGS].sort());
});
