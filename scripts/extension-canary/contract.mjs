#!/usr/bin/env node
// Static check that the installed Copilot CLI still exposes every SDK surface
// and launch flag the bundled extensions and rotation scripts depend on.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const repoRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));

// Flags the rotation launcher writes, plus the flags the live canary launches
// with. contract.test.mjs keeps the rotation list in sync with rotate.sh.
export const ROTATION_FLAGS = ["--new-session-id", "--name", "--mode", "-C", "--interactive"];
export const CANARY_FLAGS = ["--session-id", "--plugin-dir", "--model", "--allow-all", "--name"];

const identifier = "[A-Za-z_$][\\w$]*";

function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");
}

export function parseCliVersion(output) {
  const match = /(\d+\.\d+\.\d+(?:-[\w.]+)?)/.exec(output);
  if (!match) throw new Error(`could not parse a version from: ${output.trim()}`);
  return match[1];
}

// Returns every method path ("queue.sendNow") in the createSessionRpc return type.
export function extractSessionRpcMethods(rpcDts) {
  const start = rpcDts.indexOf("export declare function createSessionRpc(");
  if (start < 0) throw new Error("createSessionRpc declaration not found");
  const text = stripComments(rpcDts.slice(start));
  const open = text.indexOf("): {");
  if (open < 0) throw new Error("createSessionRpc return type not found");
  const member = new RegExp(`(${identifier})\\??\\s*:\\s*([({])`, "y");
  const stack = [{ name: null, namespace: true }];
  const methods = new Set();
  let paren = 0;
  let index = open + 4;
  while (index < text.length && stack.length > 0) {
    const top = stack[stack.length - 1];
    if (paren === 0 && top.namespace && !/[\w$]/.test(text[index - 1])) {
      member.lastIndex = index;
      const match = member.exec(text);
      if (match) {
        const path = [...stack.slice(1).map((frame) => frame.name), match[1]].join(".");
        if (match[2] === "(") {
          methods.add(path);
          paren = 1;
        } else {
          stack.push({ name: match[1], namespace: true });
        }
        index = member.lastIndex;
        continue;
      }
    }
    const char = text[index];
    if (char === "(") paren += 1;
    else if (char === ")") paren -= 1;
    else if (char === "{") stack.push({ name: null, namespace: false });
    else if (char === "}") stack.pop();
    index += 1;
  }
  return methods;
}

export function collectExtensionUsage(sources) {
  const usage = {
    rpcMethods: new Map(),
    eventTypes: new Map(),
    rawRequests: new Map(),
    sdkImports: new Map(),
    sessionMethods: new Map(),
  };
  const add = (map, key, path) => {
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(path);
  };
  const patterns = [
    [usage.rpcMethods, new RegExp(`\\.rpc\\??\\.((?:${identifier}\\??\\.)*${identifier})\\s*\\(`, "g"), (m) => m[1].replaceAll("?", "")],
    [usage.eventTypes, /\btype\s*===?\s*["']([a-z_]+\.[\w.]+)["']/g, (m) => m[1]],
    [usage.eventTypes, /\.on\(\s*["']([a-z_]+\.[\w.]+)["']/g, (m) => m[1]],
    [usage.rawRequests, /sendRequest\(\s*["']([\w.]+)["']/g, (m) => m[1]],
    [usage.sessionMethods, /\bsession\.(send|on)\s*\(/g, (m) => m[1]],
  ];
  for (const { path, content } of sources) {
    const code = stripComments(content);
    for (const [map, pattern, key] of patterns) {
      for (const match of code.matchAll(pattern)) add(map, key(match), path);
    }
    for (const match of code.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']@github\/copilot-sdk\/extension["']/g)) {
      for (const name of match[1].split(",")) {
        const imported = name.trim().split(/\s+as\s+/)[0].replace(/^type\s+/, "");
        if (imported) add(usage.sdkImports, imported, path);
      }
    }
  }
  return usage;
}

export function flagAvailable(flag, help, cliMain) {
  const escaped = flag.replace(/[-]/g, "\\-");
  if (new RegExp(`(^|[\\s,])${escaped}([\\s,=<\\[]|$)`, "m").test(help)) return "visible";
  if ([`"${flag}"`, `"${flag} `, `"${flag}=`].some((needle) => cliMain.includes(needle))) {
    return "hidden";
  }
  return null;
}

// Names a declaration file actually exports, so a name that survives only in a
// doc comment does not count.
export function exportedNames(dts) {
  const names = new Set();
  for (const match of dts.matchAll(/^export\s+(?:declare\s+)?(?:async\s+)?(?:function|const|let|var|class|type|interface|enum)\s+([A-Za-z_$][\w$]*)/gm)) {
    names.add(match[1]);
  }
  for (const match of dts.matchAll(/^export\s+(?:type\s+)?\{([^}]*)\}/gm)) {
    for (const entry of match[1].split(",")) {
      const name = entry.trim().replace(/^type\s+/, "").split(/\s+as\s+/).at(-1);
      if (name) names.add(name);
    }
  }
  return names;
}

export function checkContract({ usage, sdk, help, cliMain, flags }) {
  const failures = [];
  const where = (paths) => [...paths].join(", ");
  const sessionRpc = extractSessionRpcMethods(sdk.rpcDts);
  for (const [method, paths] of usage.rpcMethods) {
    if (!sessionRpc.has(method)) {
      failures.push(`session RPC method rpc.${method} is missing (used in ${where(paths)})`);
    }
  }
  for (const [type, paths] of usage.eventTypes) {
    if (!sdk.eventsDts.includes(`type: "${type}"`)) {
      failures.push(`session event ${type} is missing (used in ${where(paths)})`);
    }
  }
  for (const [method, paths] of usage.rawRequests) {
    if (!sdk.indexJs.includes(`"${method}"`) && !cliMain.includes(`"${method}"`)) {
      failures.push(`raw request ${method} is missing (used in ${where(paths)})`);
    }
  }
  for (const [name, paths] of usage.sdkImports) {
    if (!exportedNames(sdk.extensionDts).has(name)) {
      failures.push(`SDK export ${name} is missing from @github/copilot-sdk/extension (used in ${where(paths)})`);
    }
  }
  for (const [name, paths] of usage.sessionMethods) {
    if (!new RegExp(`^\\s+${name}\\s*[<(]`, "m").test(sdk.sessionDts)) {
      failures.push(`session.${name}() is missing (used in ${where(paths)})`);
    }
  }
  const flagStatus = {};
  for (const flag of flags) {
    flagStatus[flag] = flagAvailable(flag, help, cliMain);
    if (!flagStatus[flag]) failures.push(`launch flag ${flag} is no longer accepted`);
  }
  return {
    ok: failures.length === 0,
    failures,
    checked: {
      rpcMethods: usage.rpcMethods.size,
      eventTypes: usage.eventTypes.size,
      rawRequests: usage.rawRequests.size,
      sdkImports: usage.sdkImports.size,
      sessionMethods: usage.sessionMethods.size,
      flags: flagStatus,
    },
  };
}

async function* walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else yield path;
  }
}

export async function readExtensionSources(root = repoRoot) {
  const sources = [];
  for await (const path of walk(join(root, "extensions"))) {
    if (!path.endsWith(".mjs") || path.endsWith(".test.mjs")) continue;
    sources.push({ path: relative(root, path), content: await readFile(path, "utf8") });
  }
  return sources;
}

export async function cliVersion(copilotBin = "copilot") {
  const { stdout } = await execFileAsync(copilotBin, ["--version"], { timeout: 60_000 });
  return parseCliVersion(stdout);
}

export async function findPackageDir(version, { env = process.env, home = homedir() } = {}) {
  const roots = [
    join(home, "Library", "Caches", "copilot", "pkg"),
    join(env.XDG_CACHE_HOME || join(home, ".cache"), "copilot", "pkg"),
  ];
  for (const root of roots) {
    if (!existsSync(root)) continue;
    for (const platform of await readdir(root)) {
      const candidate = join(root, platform, version);
      if (existsSync(join(candidate, "copilot-sdk", "generated", "rpc.d.ts"))) return candidate;
    }
  }
  throw new Error(`no unpacked Copilot CLI ${version} package with copilot-sdk under ${roots.join(" or ")}`);
}

export async function runContract({ copilotBin = "copilot", packageDir, root = repoRoot } = {}) {
  const version = await cliVersion(copilotBin);
  const dir = packageDir ?? (await findPackageDir(version));
  const sdkDir = join(dir, "copilot-sdk");
  const read = (path) => readFile(path, "utf8");
  const [rpcDts, eventsDts, extensionDts, sessionDts, indexJs, cliMain, helpResult] =
    await Promise.all([
      read(join(sdkDir, "generated", "rpc.d.ts")),
      read(join(sdkDir, "generated", "session-events.d.ts")),
      read(join(sdkDir, "extension.d.ts")),
      read(join(sdkDir, "session.d.ts")),
      read(join(sdkDir, "index.js")),
      read(join(dir, "cli-main.js")),
      execFileAsync(copilotBin, ["--help"], { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 }),
    ]);
  const usage = collectExtensionUsage(await readExtensionSources(root));
  const result = checkContract({
    usage,
    sdk: { rpcDts, eventsDts, extensionDts, sessionDts, indexJs },
    help: helpResult.stdout,
    cliMain,
    flags: [...new Set([...ROTATION_FLAGS, ...CANARY_FLAGS])],
  });
  return { version, packageDir: dir, ...result };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (name) => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
  };
  try {
    const result = await runContract({
      copilotBin: option("--copilot") ?? "copilot",
      packageDir: option("--package-dir"),
    });
    if (args.includes("--json")) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`Copilot CLI ${result.version} (${result.packageDir})`);
      const { flags, ...counts } = result.checked;
      console.log(`checked ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(", ")}, ${Object.keys(flags).length} flags`);
      for (const failure of result.failures) console.log(`FAIL ${failure}`);
      console.log(result.ok ? "contract: pass" : "contract: FAIL");
    }
    process.exitCode = result.ok ? 0 : 1;
  } catch (error) {
    console.error(`contract: error: ${error.message}`);
    process.exitCode = 2;
  }
}
