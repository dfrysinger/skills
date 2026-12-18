import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  copyFile,
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  rm,
  rmdir,
  stat,
  writeFile,
} from "node:fs/promises";
import {
  constants as fsConstants,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { homedir, platform } from "node:os";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

import {
  createDiagnosticLogger,
  errorDetails,
} from "../../../extensions/session-control/diagnostics.mjs";

const execFileAsync = promisify(execFile);
const RETRYABLE_FILE_ERRORS = new Set(["EACCES", "EBUSY", "EPERM"]);

export const POKE_UNVERIFIED = 3;
export const POKE_NO_ACTIVE_COPILOT = 4;
export const POKE_REMOTE_PENDING = 5;
export const POKE_FALLBACK_DEFERRED = 6;
export const POKE_IN_PROGRESS = 7;
export const POKE_SUBMITTED = 8;
export const POKE_HELD = 9;
export const POKE_REFUSED = 10;

const MAILBOX_CONFIG_SCHEMA_VERSION = 1;
const MAILBOX_CONFIG_KEYS = new Set([
  "schemaVersion",
  "machineName",
  "remoteMailboxRoot",
]);

export class MailboxConfigurationError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "MailboxConfigurationError";
  }
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function processStartIdentity(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return undefined;
  try {
    const { stdout } =
      platform() === "win32"
        ? await execFileAsync(
            "powershell.exe",
            [
              "-NoProfile",
              "-NonInteractive",
              "-Command",
              `(Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToUniversalTime().ToString("O")`,
            ],
            { timeout: 2_000 },
          )
        : await execFileAsync(
            "ps",
            ["-o", "lstart=", "-p", String(pid)],
            { timeout: 2_000 },
          );
    const raw = stdout.trim();
    if (!raw) return undefined;
    const timestamp = Date.parse(raw);
    return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
  } catch {
    return undefined;
  }
}

let ownProcessIdentityPromise;
const activeNotificationClaims = new Set();

function validateName(name, label = "mailbox name") {
  if (
    typeof name !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(name)
  ) {
    throw new Error(`${label} must contain only letters, numbers, dot, underscore, and hyphen`);
  }
  return name;
}

const MAILBOX_PROVIDERS = new Set(["copilot", "claude", "codex", "opencode", "agy"]);

export function canonicalizeMailboxAddress(address) {
  if (typeof address !== "string") {
    throw new Error("mailbox address must be a string");
  }
  const at = address.indexOf("@");
  if (
    at === 0 ||
    at === address.length - 1 ||
    at !== address.lastIndexOf("@")
  ) {
    if (at !== -1) {
      throw new Error(
        "mailbox address must be [PROVIDER:]NAME or [PROVIDER:]NAME@MACHINE",
      );
    }
  }
  const local = at === -1 ? address : address.slice(0, at);
  const machine =
    at === -1
      ? undefined
      : validateName(address.slice(at + 1), "mailbox machine");
  const colon = local.indexOf(":");
  if (colon !== local.lastIndexOf(":")) {
    throw new Error(
      "mailbox address must be [PROVIDER:]NAME or [PROVIDER:]NAME@MACHINE",
    );
  }
  const provider =
    colon === -1 ? "copilot" : local.slice(0, colon);
  if (!MAILBOX_PROVIDERS.has(provider)) {
    throw new Error(`unsupported mailbox provider: ${provider || "(empty)"}`);
  }
  const name = validateName(
    colon === -1 ? local : local.slice(colon + 1),
    "mailbox agent",
  );
  const canonical = `${provider}:${name}${machine ? `@${machine}` : ""}`;
  return {
    address: canonical,
    provider,
    name,
    ...(machine ? { machine } : {}),
  };
}

export function parseMailboxAddress(address) {
  const canonical = canonicalizeMailboxAddress(address);
  if (!address.includes(":")) {
    return {
      address: `${canonical.name}${canonical.machine ? `@${canonical.machine}` : ""}`,
      name: canonical.name,
      ...(canonical.machine ? { machine: canonical.machine } : {}),
    };
  }
  return canonical;
}

export function mailboxPathKey(address) {
  const parsed = canonicalizeMailboxAddress(address);
  const leaf = `${parsed.name}${parsed.machine ? `@${parsed.machine}` : ""}`;
  return parsed.provider === "copilot"
    ? leaf
    : join("_providers", parsed.provider, leaf);
}

function localMailboxAddress(address) {
  const parsed = canonicalizeMailboxAddress(address);
  return parsed.provider === "copilot"
    ? parsed.name
    : `${parsed.provider}:${parsed.name}`;
}

function envelopeRecipient(address) {
  const parsed = canonicalizeMailboxAddress(address);
  if (parsed.provider === "copilot" && !address.includes(":")) {
    return { name: parsed.machine ? `${parsed.name}@${parsed.machine}` : parsed.name };
  }
  return parsed;
}

function senderIdentity(sender) {
  if (sender === "unknown") return { name: sender };
  const parsed = canonicalizeMailboxAddress(sender);
  if (parsed.provider === "copilot" && !sender.includes(":")) {
    return { name: parsed.name };
  }
  return parsed;
}

export function configuredMachineName(explicitMachine) {
  const machine = explicitMachine ?? process.env.COPILOT_AGENT_MACHINE;
  return machine
    ? validateName(machine, explicitMachine ? "machine name" : "COPILOT_AGENT_MACHINE")
    : undefined;
}

async function pathExists(path) {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (error?.code === "ENOENT" || error?.code === "ENOTDIR") return false;
    throw error;
  }
}

async function atomicWrite(path, content, mode = 0o600) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporaryPath = join(
    dirname(path),
    `.${basename(path)}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`,
  );
  try {
    await writeFile(temporaryPath, content, { encoding: "utf8", mode });
    await rename(temporaryPath, path);
  } finally {
    await rm(temporaryPath, { force: true });
  }
}

async function renameWithRetries(source, destination) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rename(source, destination);
      return;
    } catch (error) {
      if (!RETRYABLE_FILE_ERRORS.has(error?.code) || attempt >= 9) throw error;
      await sleep(200);
    }
  }
}

async function rmWithRetries(path, options = {}) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rm(path, options);
      return;
    } catch (error) {
      if (!RETRYABLE_FILE_ERRORS.has(error?.code) || attempt >= 9) throw error;
      await sleep(200);
    }
  }
}

async function runNode(script, args, env) {
  const nodeExecutable = process.env.COPILOT_MAILBOX_NODE ?? "node";
  const child = spawn(nodeExecutable, [script, ...args], {
    env: { ...process.env, ...env },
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
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", (code, signal) => {
      resolve({ code, signal, stdout, stderr });
    });
  });
}

function receiptFromOutput(output) {
  for (const line of output.trim().split("\n").reverse()) {
    if (!line.startsWith("{")) continue;
    try {
      return JSON.parse(line);
    } catch {
      // Continue past non-receipt diagnostic output.
    }
  }
  return undefined;
}

function compactTimestamp(date = new Date()) {
  return date.toISOString().replaceAll(/[-:.]/g, "").replace("Z", "Z-");
}

export function defaultMailboxRoot() {
  return (
    process.env.MAILBOX_LOCAL_ROOT ??
    process.env.MAILBOX_ROOT ??
    join(homedir(), ".copilot", "mailbox")
  );
}

export function defaultRemoteMailboxRoot() {
  return process.env.MAILBOX_REMOTE_ROOT;
}

export function defaultStateRoot() {
  return process.env.MAILBOX_STATE_ROOT ?? join(homedir(), ".copilot", "mailbox-state");
}

export function defaultMailboxConfigPath() {
  return process.env.MAILBOX_CONFIG_PATH ?? join(homedir(), ".copilot", "mailbox-config.json");
}

function validateAbsolutePath(path, label) {
  if (typeof path !== "string" || !path || !isAbsolute(path)) {
    throw new MailboxConfigurationError(`${label} must be an absolute path`);
  }
  return path;
}

function normalizedPath(path) {
  const normalized = resolve(path);
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

function pathContains(parent, child) {
  const path = relative(normalizedPath(parent), normalizedPath(child));
  return (
    path === "" ||
    (path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path))
  );
}

function validateDisjointRoots(mailboxRoot, stateRoot, remoteMailboxRoot) {
  if (!remoteMailboxRoot) return;
  for (const [label, localRoot] of [
    ["MAILBOX_LOCAL_ROOT", mailboxRoot],
    ["MAILBOX_STATE_ROOT", stateRoot],
  ]) {
    if (
      pathContains(localRoot, remoteMailboxRoot) ||
      pathContains(remoteMailboxRoot, localRoot)
    ) {
      throw new MailboxConfigurationError(
        `MAILBOX_REMOTE_ROOT must be path-disjoint from ${label}`,
      );
    }
  }
}

export function readMailboxConfiguration(
  configPath = defaultMailboxConfigPath(),
) {
  const explicitPath = process.env.MAILBOX_CONFIG_PATH !== undefined;
  let metadata;
  try {
    metadata = statSync(configPath);
  } catch (error) {
    if (error?.code === "ENOENT" && !explicitPath) return undefined;
    throw new MailboxConfigurationError(
      `cannot read mailbox configuration at ${configPath}`,
      { cause: error },
    );
  }
  if (!metadata.isFile()) {
    throw new MailboxConfigurationError(
      `mailbox configuration is not a regular file: ${configPath}`,
    );
  }

  let configuration;
  try {
    configuration = JSON.parse(readFileSync(configPath, "utf8"));
  } catch (error) {
    throw new MailboxConfigurationError(
      `invalid mailbox configuration JSON at ${configPath}`,
      { cause: error },
    );
  }
  if (
    !configuration ||
    typeof configuration !== "object" ||
    Array.isArray(configuration)
  ) {
    throw new MailboxConfigurationError(
      `mailbox configuration must be a JSON object: ${configPath}`,
    );
  }
  for (const key of Object.keys(configuration)) {
    if (!MAILBOX_CONFIG_KEYS.has(key)) {
      throw new MailboxConfigurationError(
        `unknown mailbox configuration field: ${key}`,
      );
    }
  }
  if (configuration.schemaVersion !== MAILBOX_CONFIG_SCHEMA_VERSION) {
    throw new MailboxConfigurationError(
      `unsupported mailbox configuration schemaVersion: ${configuration.schemaVersion}`,
    );
  }

  let machineName;
  try {
    machineName = validateName(
      configuration.machineName,
      "mailbox configuration machineName",
    );
  } catch (error) {
    throw new MailboxConfigurationError(error.message, { cause: error });
  }
  const remoteMailboxRoot = validateAbsolutePath(
    configuration.remoteMailboxRoot,
    "mailbox configuration remoteMailboxRoot",
  );
  return { machineName, remoteMailboxRoot, configPath };
}

export async function writeMailboxConfiguration({
  machineName,
  remoteMailboxRoot,
  configPath = defaultMailboxConfigPath(),
}) {
  const configuration = {
    schemaVersion: MAILBOX_CONFIG_SCHEMA_VERSION,
    machineName: validateName(machineName, "machine name"),
    remoteMailboxRoot: validateAbsolutePath(
      remoteMailboxRoot,
      "remote mailbox root",
    ),
  };
  await atomicWrite(configPath, `${JSON.stringify(configuration, null, 2)}\n`);
  return { ...configuration, configPath };
}

export async function resolveOwnName(explicitName) {
  if (explicitName) return validateName(explicitName, "agent name");
  if (process.env.COPILOT_AGENT_NAME) {
    return validateName(process.env.COPILOT_AGENT_NAME, "COPILOT_AGENT_NAME");
  }
  if (!process.env.TMUX_PANE) return undefined;
  try {
    const { stdout } = await execFileAsync("tmux", [
      "display-message",
      "-p",
      "-t",
      process.env.TMUX_PANE,
      "#{session_name}",
    ]);
    const name = stdout.trim();
    return name ? validateName(name, "tmux session name") : undefined;
  } catch {
    return undefined;
  }
}

export async function resolveOwnAddress(explicitAddress) {
  const configured = explicitAddress ?? process.env.MAILBOX_SELF_ADDRESS;
  if (configured !== undefined) {
    try {
      const parsed = canonicalizeMailboxAddress(configured);
      if (parsed.machine) {
        throw new Error("must not include a machine qualifier");
      }
      return parsed.provider === "copilot"
        ? parsed.name
        : parsed.address;
    } catch (error) {
      throw new Error(`MAILBOX_SELF_ADDRESS is invalid: ${error.message}`);
    }
  }
  if (
    process.env.CLAUDE_CODE_MESSAGING_SOCKET ||
    process.env.CODEX_AGENT_STACK_REMOTE_TOKEN ||
    process.env.CODEX_APP_SERVER_ENDPOINT ||
    process.env.CODEX_LAUNCHER_PID ||
    process.env.AGY_AGENT_STACK
  ) {
    throw new Error(
      "MAILBOX_SELF_ADDRESS is required for an Agent Stack provider session",
    );
  }
  return resolveOwnName();
}

export function createMailbox(options = {}) {
  const mailboxRoot = options.mailboxRoot ?? defaultMailboxRoot();
  const remoteMailboxRoot =
    options.remoteMailboxRoot === null
      ? undefined
      : options.remoteMailboxRoot ?? defaultRemoteMailboxRoot();
  const stateRoot = options.stateRoot ?? defaultStateRoot();
  const machineName =
    options.machineName === null
      ? undefined
      : configuredMachineName(options.machineName);
  const requestCli =
    options.requestCli ??
    join(
      dirname(fileURLToPath(import.meta.url)),
      "../../../extensions/session-control/request.mjs",
    );
  const terminalPokeCli =
    options.terminalPokeCli === null
      ? undefined
      : options.terminalPokeCli ??
        (process.platform === "darwin"
          ? join(dirname(fileURLToPath(import.meta.url)), "mailbox-poke.sh")
          : undefined);
  const diagnostics = createDiagnosticLogger(stateRoot, "mailbox.jsonl", {
    component: "mailbox",
    pid: process.pid,
  });
  const inspectProcessIdentity = options.processIdentity ?? processStartIdentity;
  const processIdentityPromise = options.processIdentity
    ? Promise.resolve(inspectProcessIdentity(process.pid))
    : (ownProcessIdentityPromise ??= processStartIdentity(process.pid));
  const attachmentObservations = new Map();
  const wakeupAdapters = options.wakeupAdapters ?? {};

  function mailboxRootFor(address) {
    const parsed = parseMailboxAddress(address);
    if (!parsed.machine) return mailboxRoot;
    if (!remoteMailboxRoot) {
      throw new Error(
        "MAILBOX_REMOTE_ROOT is required for cross-computer mailbox addresses",
      );
    }
    return remoteMailboxRoot;
  }

  function mailboxDirectory(address, state) {
    return join(
      mailboxRootFor(address),
      mailboxPathKey(address),
      state,
    );
  }

  function localAddresses(address) {
    return [localMailboxAddress(address)];
  }

  function watchAddresses(address) {
    const parsed = canonicalizeMailboxAddress(address);
    if (parsed.machine) {
      throw new Error("watch address must not already include a machine");
    }
    const local =
      parsed.provider === "copilot" ? parsed.name : parsed.address;
    return [
      local,
      ...(machineName && remoteMailboxRoot
        ? [`${local}@${machineName}`]
        : []),
    ];
  }

  function requireLocalAddress(address) {
    const parsed = parseMailboxAddress(address);
    if (parsed.machine) {
      throw new Error(
        `mailbox ${parsed.address} is remote transport; local mailbox operations use ${parsed.name}`,
      );
    }
    return parsed;
  }

  function requireWatchAddress(address) {
    const parsed = parseMailboxAddress(address);
    if (parsed.machine && parsed.machine !== machineName) {
      throw new Error(
        `mailbox ${parsed.address} belongs to machine ${parsed.machine}`,
      );
    }
    return parsed;
  }

  async function attachmentsAreReady(address, envelope, requireStableAttachments) {
    if (!Array.isArray(envelope.attachments)) return false;
    let ready = true;
    for (const attachment of envelope.attachments) {
      if (
        typeof attachment !== "string" ||
        basename(attachment) !== attachment ||
        attachment === "." ||
        attachment === ".."
      ) {
        return false;
      }
      const path = join(mailboxDirectory(address, "pending"), envelope.id, attachment);
      try {
        const metadata = await stat(path);
        if (!metadata.isFile()) return false;
        if (requireStableAttachments) {
          const signature = `${metadata.size}:${metadata.mtimeMs}`;
          if (attachmentObservations.get(path) !== signature) ready = false;
          attachmentObservations.set(path, signature);
        }
      } catch (error) {
        if (error?.code !== "ENOENT" && !RETRYABLE_FILE_ERRORS.has(error?.code)) {
          throw error;
        }
        ready = false;
      }
    }
    return ready;
  }

  async function pendingEnvelopes(
    address,
    { requireStableAttachments = false } = {},
  ) {
    const mailboxAddress = parseMailboxAddress(address).address;
    const directory = mailboxDirectory(mailboxAddress, "pending");
    let names;
    try {
      names = await readdir(directory);
    } catch (error) {
      if (error?.code === "ENOENT") return [];
      throw error;
    }
    const envelopes = [];
    for (const filename of names.filter((entry) => entry.endsWith(".json")).sort()) {
      const path = join(directory, filename);
      try {
        const envelope = JSON.parse(await readFile(path, "utf8"));
        if (
          envelope.id !== filename.slice(0, -5) ||
          localMailboxAddress(
            envelope.to?.address ?? envelope.to?.name,
          ) !== localMailboxAddress(mailboxAddress)
        ) {
          diagnostics.log("envelope.invalid", {
            mailbox: mailboxAddress,
            path,
            error: { message: "envelope identity does not match its path" },
          });
          continue;
        }
        if (
          !(await attachmentsAreReady(
            mailboxAddress,
            envelope,
            requireStableAttachments,
          ))
        ) {
          diagnostics.log("envelope.attachments_pending", {
            mailbox: mailboxAddress,
            envelopeId: envelope.id,
            attachmentCount: Array.isArray(envelope.attachments)
              ? envelope.attachments.length
              : undefined,
          });
          continue;
        }
        envelopes.push({ envelope, path });
      } catch (error) {
        diagnostics.log("envelope.unreadable", {
          mailbox: mailboxAddress,
          path,
          error: errorDetails(error),
        });
      }
    }
    return envelopes;
  }

  async function pendingEnvelopeIds(name) {
    const directory = mailboxDirectory(name, "pending");
    try {
      return new Set(
        (await readdir(directory))
          .filter((entry) => entry.endsWith(".json"))
          .map((entry) => entry.slice(0, -5)),
      );
    } catch (error) {
      if (error?.code === "ENOENT") return new Set();
      throw error;
    }
  }

  function remoteOutboxDirectory(kind, address) {
    const key = mailboxPathKey(address);
    const parsed = canonicalizeMailboxAddress(address);
    if (kind === "envelopes" && parsed.provider !== "copilot") {
      return join(
        stateRoot,
        "remote-outbox",
        "provider-envelopes",
        parsed.provider,
        `${parsed.name}${parsed.machine ? `@${parsed.machine}` : ""}`,
      );
    }
    return join(
      stateRoot,
      "remote-outbox",
      kind,
      key,
    );
  }

  function importedMarkerPath(address, id) {
    return join(
      stateRoot,
      "remote-imported",
      mailboxPathKey(address),
      `${id}.imported`,
    );
  }

  async function copyImmutable(source, destination) {
    await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
    async function destinationMatches() {
      if (!(await pathExists(destination))) return false;
      const [sourceBytes, destinationBytes] = await Promise.all([
        readFile(source),
        readFile(destination),
      ]);
      if (!sourceBytes.equals(destinationBytes)) {
        throw new Error(`immutable transport collision at ${destination}`);
      }
      return true;
    }

    if (await destinationMatches()) return;

    const temporary = `${destination}.uploading-${process.pid}-${randomBytes(6).toString("hex")}`;
    try {
      await copyFile(source, temporary, fsConstants.COPYFILE_EXCL);
      if (await destinationMatches()) return;
      try {
        await rename(temporary, destination);
      } catch (error) {
        if (error?.code !== "EEXIST" || !(await destinationMatches())) {
          throw error;
        }
      }
    } finally {
      await rm(temporary, { force: true });
    }
  }

  async function stageRemoteEnvelope(address, envelope, sourceFiles) {
    const directory = remoteOutboxDirectory("envelopes", address);
    const attachmentDirectory = join(directory, envelope.id);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    if (sourceFiles.length > 0) {
      await mkdir(attachmentDirectory, { recursive: true, mode: 0o700 });
    }
    for (const { source, name } of sourceFiles) {
      await copyFile(source, join(attachmentDirectory, name));
    }
    const envelopePath = join(directory, `${envelope.id}.json`);
    await atomicWrite(envelopePath, `${JSON.stringify(envelope, null, 2)}\n`);
    return envelopePath;
  }

  async function publishStagedRemoteEnvelope(
    address,
    id,
    outbox = remoteOutboxDirectory("envelopes", address),
  ) {
    const sourceEnvelope = join(outbox, `${id}.json`);
    const envelope = JSON.parse(await readFile(sourceEnvelope, "utf8"));
    const remotePending = mailboxDirectory(address, "pending");
    for (const attachment of envelope.attachments) {
      await copyImmutable(
        join(outbox, id, attachment),
        join(remotePending, id, attachment),
      );
    }
    await copyImmutable(sourceEnvelope, join(remotePending, `${id}.json`));
    await rm(sourceEnvelope, { force: true });
    await rm(join(outbox, id), { recursive: true, force: true });
  }

  async function flushRemoteOutbox() {
    if (!remoteMailboxRoot) return;
    const envelopeRoots = [
      join(stateRoot, "remote-outbox", "envelopes"),
      join(stateRoot, "remote-outbox", "provider-envelopes"),
    ];
    async function stagedEnvelopes(directory) {
      const result = [];
      let entries = [];
      try {
        entries = await readdir(directory, { withFileTypes: true });
      } catch (error) {
        if (error?.code === "ENOENT") return result;
        throw error;
      }
      for (const entry of entries) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) result.push(...(await stagedEnvelopes(path)));
        else if (entry.name.endsWith(".json")) result.push(path);
      }
      return result;
    }
    async function removeEmptyDirectories(directory) {
      let entries;
      try {
        entries = await readdir(directory, { withFileTypes: true });
      } catch (error) {
        if (error?.code === "ENOENT") return;
        throw error;
      }
      for (const entry of entries) {
        if (entry.isDirectory()) {
          await removeEmptyDirectories(join(directory, entry.name));
        }
      }
      try {
        await rmdir(directory);
      } catch (error) {
        if (
          error?.code !== "ENOENT" &&
          error?.code !== "ENOTEMPTY" &&
          error?.code !== "EEXIST"
        ) {
          throw error;
        }
      }
    }
    for (const envelopeRoot of envelopeRoots) {
      for (const source of await stagedEnvelopes(envelopeRoot)) {
        const name = basename(source);
        const id = name.slice(0, -5);
        let address;
        try {
          const envelope = JSON.parse(await readFile(source, "utf8"));
          address = envelope.to?.address ?? envelope.to?.name;
          if (!canonicalizeMailboxAddress(address).machine) continue;
        } catch (error) {
          diagnostics.log("remote.envelope_publish_failed", {
            envelopeId: id,
            error: errorDetails(error),
          });
          continue;
        }
        try {
          await publishStagedRemoteEnvelope(address, id, dirname(source));
          diagnostics.log("remote.envelope_published", {
            mailbox: address,
            envelopeId: id,
          });
        } catch (error) {
          diagnostics.log("remote.envelope_publish_failed", {
            mailbox: address,
            envelopeId: id,
            error: errorDetails(error),
          });
        }
      }
    }
    await removeEmptyDirectories(
      join(stateRoot, "remote-outbox", "envelopes", "_providers"),
    );

    const receiptRoot = join(stateRoot, "remote-outbox", "receipts");
    for (const source of await stagedEnvelopes(receiptRoot)) {
      const name = basename(source);
      const relativePath = relative(receiptRoot, source);
      try {
        await copyImmutable(
          source,
          join(remoteMailboxRoot, "receipts", relativePath),
        );
        await rm(source, { force: true });
        diagnostics.log("remote.receipt_published", {
          envelopeId: name.slice(0, -5),
        });
      } catch (error) {
        diagnostics.log("remote.receipt_publish_failed", {
          envelopeId: name.slice(0, -5),
          error: errorDetails(error),
        });
      }
    }
  }

  async function importRemote(address) {
    const parsed = requireWatchAddress(address);
    if (!parsed.machine) return 0;
    const envelopes = await pendingEnvelopes(parsed.address, {
      requireStableAttachments: true,
    });
    let imported = 0;
    for (const { envelope, path } of envelopes) {
      const markerPath = importedMarkerPath(parsed.address, envelope.id);
      if (await pathExists(markerPath)) continue;
      const localAddress = localMailboxAddress(parsed.address);
      const localPending = mailboxDirectory(localAddress, "pending");
      const localEnvelopePath = join(localPending, `${envelope.id}.json`);
      const localDeliveredPath = join(
        mailboxDirectory(localAddress, "delivered"),
        `${envelope.id}.json`,
      );
      if (
        !(await pathExists(localEnvelopePath)) &&
        !(await pathExists(localDeliveredPath))
      ) {
        const localAttachmentDirectory = join(localPending, envelope.id);
        for (const attachment of envelope.attachments) {
          await copyImmutable(
            join(dirname(path), envelope.id, attachment),
            join(localAttachmentDirectory, attachment),
          );
        }
        await atomicWrite(
          localEnvelopePath,
          `${JSON.stringify({
            ...envelope,
            to: envelopeRecipient(localAddress),
            transport: {
              kind: "remote",
              address: parsed.address,
            },
          }, null, 2)}\n`,
        );
      }
      await atomicWrite(markerPath, `${new Date().toISOString()}\n`);
      diagnostics.log("remote.envelope_imported", {
        mailbox: parsed.address,
        localMailbox: localAddress,
        envelopeId: envelope.id,
      });
      imported += 1;
    }
    return imported;
  }

  async function send({
    recipient,
    sender = "unknown",
    summary,
    message,
    files = [],
    wake = true,
    wait = false,
  }) {
    const target = parseMailboxAddress(recipient);
    const canonicalTarget = canonicalizeMailboxAddress(recipient);
    const from = senderIdentity(sender);
    if (!summary) throw new Error("summary is required");
    if (!message) throw new Error("message is required");

    const id = `${compactTimestamp()}${process.pid}-${randomBytes(6).toString("hex")}`;
    const pending = mailboxDirectory(target.address, "pending");
    const publishedEnvelopePath = join(pending, `${id}.json`);
    let envelopePath = publishedEnvelopePath;
    const attachmentDirectory = join(pending, id);
    const attachmentNames = [];
    let envelope;
    await mkdir(
      target.machine
        ? remoteOutboxDirectory("envelopes", target.address)
        : pending,
      { recursive: true, mode: 0o700 },
    );
    try {
      if (!target.machine && files.length > 0) {
        await mkdir(attachmentDirectory, { mode: 0o700 });
      }
      const sourceFiles = [];
      for (const source of files) {
        let destinationName = basename(source);
        if (!destinationName) throw new Error(`attachment has no filename: ${source}`);
        if (attachmentNames.includes(destinationName)) {
          const dot = destinationName.lastIndexOf(".");
          const stem = dot > 0 ? destinationName.slice(0, dot) : destinationName;
          const extension = dot > 0 ? destinationName.slice(dot) : "";
          let suffix = 2;
          while (attachmentNames.includes(`${stem}-${suffix}${extension}`)) suffix += 1;
          destinationName = `${stem}-${suffix}${extension}`;
        }
        if (!target.machine) {
          await copyFile(source, join(attachmentDirectory, destinationName));
        }
        sourceFiles.push({ source, name: destinationName });
        attachmentNames.push(destinationName);
      }
      envelope = {
        id,
        from,
        to: envelopeRecipient(recipient),
        summary,
        message,
        attachments: attachmentNames,
        sent_at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
      };
      if (target.machine) {
        envelopePath = await stageRemoteEnvelope(
          target.address,
          envelope,
          sourceFiles,
        );
        await flushRemoteOutbox();
        if (await pathExists(publishedEnvelopePath)) {
          envelopePath = publishedEnvelopePath;
        }
      } else {
        await atomicWrite(
          publishedEnvelopePath,
          `${JSON.stringify(envelope, null, 2)}\n`,
        );
      }
      diagnostics.log("envelope.published", {
        envelopeId: id,
        sender,
        recipient: target.address,
        recipientMachine: target.machine,
        attachmentCount: attachmentNames.length,
      });
    } catch (error) {
      if (!target.machine) {
        await rm(envelopePath, { force: true });
        await rm(attachmentDirectory, { recursive: true, force: true });
      }
      diagnostics.log("envelope.publish_failed", {
        envelopeId: id,
        sender,
        recipient: target.address,
        recipientMachine: target.machine,
        error: errorDetails(error),
      });
      throw error;
    }

    let wakeup = { status: "skipped", detail: "wakeup disabled" };
    if (wake) {
      if (target.machine && target.machine !== machineName) {
        wakeup = {
          status: "remote-pending",
          detail: `waiting for mailbox watcher on ${target.machine}`,
        };
      } else {
        try {
          if (target.machine) {
            await importRemote(target.address);
            await importRemote(target.address);
          }
          wakeup = await poke(localMailboxAddress(canonicalTarget.address), {
            targetName:
              canonicalTarget.provider === "copilot"
                ? target.name
                : `${canonicalTarget.provider}-${target.name}`,
            wait,
          });
        } catch (error) {
          diagnostics.log("wakeup.failed", {
            mailbox: target.address,
            envelopeId: id,
            error: errorDetails(error),
          });
          wakeup = { status: "unverified", detail: error.message };
        }
      }
    }
    return {
      envelope,
      envelopePath,
      wakeup,
    };
  }

  async function check(address) {
    return pendingEnvelopes(requireLocalAddress(address).address);
  }

  async function read(address, id) {
    const mailboxAddress = requireLocalAddress(address).address;
    validateName(id, "envelope id");
    const path = join(mailboxDirectory(mailboxAddress, "pending"), `${id}.json`);
    const envelope = JSON.parse(await readFile(path, "utf8"));
    if (
      envelope.id !== id ||
      localMailboxAddress(envelope.to?.address ?? envelope.to?.name) !==
        localMailboxAddress(mailboxAddress)
    ) {
      throw new Error("envelope identity does not match the requested mailbox");
    }
    return {
      envelope,
      attachmentDirectory: join(mailboxDirectory(mailboxAddress, "pending"), id),
      mailboxAddress,
    };
  }

  async function acknowledge(address, id) {
    const mailboxAddress = requireLocalAddress(address).address;
    validateName(id, "envelope id");
    const pending = mailboxDirectory(mailboxAddress, "pending");
    const delivered = mailboxDirectory(mailboxAddress, "delivered");
    const envelopeSource = join(pending, `${id}.json`);
    const attachmentSource = join(pending, id);
    const envelopeDestination = join(delivered, `${id}.json`);
    const attachmentDestination = join(delivered, id);
    const { envelope } = await read(mailboxAddress, id);
    await mkdir(delivered, { recursive: true, mode: 0o700 });

    let movedAttachments = false;
    if (await pathExists(attachmentSource)) {
      await renameWithRetries(attachmentSource, attachmentDestination);
      movedAttachments = true;
    }
    try {
      await renameWithRetries(envelopeSource, envelopeDestination);
    } catch (error) {
      if (movedAttachments) {
        try {
          await renameWithRetries(attachmentDestination, attachmentSource);
        } catch (rollbackError) {
          diagnostics.log("envelope.ack_rollback_failed", {
            envelopeId: id,
            mailbox: mailboxAddress,
            error: errorDetails(rollbackError),
          });
        }
      }
      throw error;
    }
    diagnostics.log("envelope.acknowledged", {
      envelopeId: id,
      mailbox: mailboxAddress,
    });
    if (envelope.transport?.kind === "remote") {
      try {
        const receiptPath = join(
          remoteOutboxDirectory("receipts", envelope.transport.address),
          `${id}.json`,
        );
        await atomicWrite(
          receiptPath,
          `${JSON.stringify({
            envelopeId: id,
            mailbox: envelope.transport.address,
            acknowledgedBy: mailboxAddress,
            acknowledgedAt: new Date().toISOString(),
          }, null, 2)}\n`,
        );
        await flushRemoteOutbox();
      } catch (error) {
        diagnostics.log("remote.receipt_queue_failed", {
          mailbox: envelope.transport.address,
          envelopeId: id,
          error: errorDetails(error),
        });
      }
    }
    return envelopeDestination;
  }

  async function checkLocal(name) {
    const results = await Promise.all(
      localAddresses(name).map(async (address) =>
        (await check(address)).map((entry) => ({
          ...entry,
          mailboxAddress: address,
        })),
      ),
    );
    return results.flat().sort((left, right) =>
      left.envelope.id.localeCompare(right.envelope.id),
    );
  }

  async function findLocalEnvelope(name, id) {
    validateName(id, "envelope id");
    const matches = [];
    for (const address of localAddresses(name)) {
      try {
        matches.push(await read(address, id));
      } catch (error) {
        if (error?.code !== "ENOENT") throw error;
      }
    }
    if (matches.length === 0) {
      const error = new Error(`envelope ${id} was not found for ${name}`);
      error.code = "ENOENT";
      throw error;
    }
    if (matches.length > 1) {
      throw new Error(
        `envelope ${id} is ambiguous across ${matches
          .map(({ mailboxAddress }) => mailboxAddress)
          .join(" and ")}`,
      );
    }
    return matches[0];
  }

  async function readLocal(name, id) {
    return findLocalEnvelope(localMailboxAddress(name), id);
  }

  async function acknowledgeLocal(name, id) {
    const match = await findLocalEnvelope(localMailboxAddress(name), id);
    return acknowledge(match.mailboxAddress, id);
  }

  async function list() {
    let mailboxes;
    try {
      mailboxes = await readdir(mailboxRoot, { withFileTypes: true });
    } catch (error) {
      if (error?.code === "ENOENT") return [];
      throw error;
    }
    const result = [];
    for (const entry of mailboxes.filter((candidate) => candidate.isDirectory())) {
      if (entry.name === "_providers") continue;
      let name;
      try {
        name = parseMailboxAddress(entry.name).address;
      } catch {
        continue;
      }
      const pending = await countJson(mailboxDirectory(name, "pending"));
      const delivered = await countJson(mailboxDirectory(name, "delivered"));
      result.push({ name, pending, delivered });
    }
    const providerRoot = join(mailboxRoot, "_providers");
    let providers = [];
    try {
      providers = await readdir(providerRoot, { withFileTypes: true });
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
    for (const provider of providers.filter((entry) => entry.isDirectory())) {
      if (!MAILBOX_PROVIDERS.has(provider.name) || provider.name === "copilot") {
        continue;
      }
      let names = [];
      try {
        names = await readdir(join(providerRoot, provider.name), {
          withFileTypes: true,
        });
      } catch (error) {
        if (error?.code !== "ENOENT") throw error;
      }
      for (const entry of names.filter((candidate) => candidate.isDirectory())) {
        const name = `${provider.name}:${entry.name}`;
        const pending = await countJson(mailboxDirectory(name, "pending"));
        const delivered = await countJson(mailboxDirectory(name, "delivered"));
        result.push({ name, pending, delivered });
      }
    }
    return result.sort((left, right) => left.name.localeCompare(right.name));
  }

  async function countJson(directory) {
    try {
      return (await readdir(directory)).filter((entry) => entry.endsWith(".json")).length;
    } catch (error) {
      if (error?.code === "ENOENT") return 0;
      throw error;
    }
  }

  async function resumeHint(name) {
    const envelopes = await checkLocal(localMailboxAddress(name));
    if (envelopes.length === 0) return "";
    return `You have ${envelopes.length} unread mailbox envelope(s) for ${name}. Run the mailbox check command before continuing other work.`;
  }

  function legacyWatermarkPath(address) {
    const parsed = parseMailboxAddress(address);
    return parsed.machine
      ? undefined
      : join(stateRoot, "watermarks", `${mailboxPathKey(address)}.txt`);
  }

  async function readLegacyWatermarks(address) {
    const result = [];
    const path = legacyWatermarkPath(address);
    if (!path) return result;
    for (const watermarkPath of [path]) {
      try {
        const value = (await readFile(watermarkPath, "utf8")).trim();
        if (value) result.push(value);
      } catch (error) {
        if (error?.code !== "ENOENT") throw error;
      }
    }
    return result;
  }

  function notificationDirectory(address) {
    return join(stateRoot, "notified", mailboxPathKey(address));
  }

  function notificationAttemptPath(address, envelopeId) {
    return join(notificationDirectory(address), `${envelopeId}.attempt`);
  }

  function unverifiedNotificationPath(address, envelopeId) {
    return join(notificationDirectory(address), `${envelopeId}.unverified`);
  }

  async function notificationAttemptId(address, envelopeId) {
    const path = notificationAttemptPath(address, envelopeId);
    try {
      const existing = (await readFile(path, "utf8")).trim();
      if (existing) return existing;
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
    const attemptId = `${Date.now()}-${randomBytes(4).toString("hex")}`;
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await atomicWrite(path, `${attemptId}\n`);
    return attemptId;
  }

  async function markUnverified(
    address,
    envelopeId,
    attemptId,
    outcome = "ambiguous",
    detail,
  ) {
    await atomicWrite(
      unverifiedNotificationPath(address, envelopeId),
      `${JSON.stringify({
        version: 1,
        attemptId,
        outcome,
        ...(detail ? { detail } : {}),
        updatedAt: new Date().toISOString(),
      }, null, 2)}\n`,
    );
  }

  async function notificationState(address, pendingIds) {
    const directory = notificationDirectory(address);
    let names = [];
    try {
      names = await readdir(directory);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
    const notified = new Set(names.filter((entry) => entry.endsWith(".notified")).map(
      (entry) => entry.slice(0, -".notified".length),
    ));
    const unverified = new Set(
      names
        .filter((entry) => entry.endsWith(".unverified"))
        .map((entry) => entry.slice(0, -".unverified".length)),
    );
    for (const legacy of await readLegacyWatermarks(address)) notified.add(legacy);
    for (const envelopeId of notified) {
      if (!pendingIds.has(envelopeId)) {
        await rm(join(directory, `${envelopeId}.notified`), { force: true });
      }
    }
    for (const envelopeId of unverified) {
      if (!pendingIds.has(envelopeId)) {
        await rm(join(directory, `${envelopeId}.unverified`), { force: true });
      }
    }
    for (const name of names.filter((entry) => entry.endsWith(".attempt"))) {
      const envelopeId = name.slice(0, -".attempt".length);
      if (!pendingIds.has(envelopeId)) {
        await rm(join(directory, name), { force: true });
      }
    }
    const outcomes = new Map();
    for (const envelopeId of unverified) {
      try {
        const value = JSON.parse(
          await readFile(
            unverifiedNotificationPath(address, envelopeId),
            "utf8",
          ),
        );
        if (value?.outcome === "attempting") {
          await markUnverified(
            address,
            envelopeId,
            value.attemptId,
            "ambiguous",
            "prior mailbox wakeup was interrupted during provider submission",
          );
          outcomes.set(envelopeId, {
            ...value,
            outcome: "ambiguous",
            detail: "prior mailbox wakeup was interrupted during provider submission",
          });
        } else if (value?.outcome) {
          outcomes.set(envelopeId, value);
        }
      } catch {
        outcomes.set(envelopeId, {
          outcome: "ambiguous",
          detail: "prior mailbox wakeup had an ambiguous side effect",
        });
      }
    }
    return { notified, unverified, outcomes };
  }

  async function markNotified(address, ids) {
    const directory = notificationDirectory(address);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await Promise.all(
      ids.map((id) =>
        atomicWrite(join(directory, `${id}.notified`), `${new Date().toISOString()}\n`),
      ),
    );
    await Promise.all(
      ids.flatMap((id) => [
        rm(notificationAttemptPath(address, id), { force: true }),
        rm(unverifiedNotificationPath(address, id), { force: true }),
      ]),
    );
  }

  async function acquireNotificationClaim(address) {
    const mailboxAddress = parseMailboxAddress(address).address;
    const path = join(
      stateRoot,
      "notifying",
      `${mailboxPathKey(mailboxAddress)}.lock`,
    );
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const claimId = randomBytes(12).toString("hex");
    const processIdentity = await processIdentityPromise;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const handle = await open(path, "wx", 0o600);
        activeNotificationClaims.add(claimId);
        try {
          await handle.writeFile(
            `${JSON.stringify({
              pid: process.pid,
              claimId,
              address: mailboxAddress,
              startedAt: new Date().toISOString(),
              ...(processIdentity ? { processIdentity } : {}),
            })}\n`,
          );
          await handle.close();
        } catch (error) {
          activeNotificationClaims.delete(claimId);
          await handle.close().catch(() => {});
          await rmWithRetries(path, { force: true }).catch(() => {});
          throw error;
        }
        return async () => {
          activeNotificationClaims.delete(claimId);
          try {
            const owner = JSON.parse(await readFile(path, "utf8"));
            if (owner?.pid === process.pid && owner?.claimId === claimId) {
              await rmWithRetries(path, { force: true });
            }
          } catch (error) {
            if (error?.code !== "ENOENT") throw error;
          }
        };
      } catch (error) {
        if (error?.code !== "EEXIST") throw error;
        let owner;
        try {
          owner = JSON.parse(await readFile(path, "utf8"));
        } catch {
          owner = undefined;
        }
        if (!owner && attempt < 4) {
          await sleep(25);
          continue;
        }
        if (owner?.pid) {
          if (
            owner.pid === process.pid &&
            owner.claimId &&
            !activeNotificationClaims.has(owner.claimId)
          ) {
            await rmWithRetries(path, { force: true });
            continue;
          }
          let ownerAlive = false;
          try {
            process.kill(owner.pid, 0);
            ownerAlive = true;
          } catch (ownerError) {
            if (ownerError?.code === "EPERM") {
              ownerAlive = true;
            } else if (ownerError?.code !== "ESRCH") {
              throw ownerError;
            }
          }
          if (ownerAlive) {
            const currentIdentity = await inspectProcessIdentity(owner.pid);
            if (!currentIdentity) {
              return undefined;
            }
            if (owner.processIdentity) {
              if (currentIdentity === owner.processIdentity) return undefined;
            } else {
              const claimStartedAt = Date.parse(owner.startedAt);
              const processStartedAt = Date.parse(currentIdentity);
              if (
                !Number.isFinite(claimStartedAt) ||
                !Number.isFinite(processStartedAt) ||
                processStartedAt <= claimStartedAt
              ) {
                return undefined;
              }
            }
          }
        }
        await rmWithRetries(path, { force: true });
      }
    }
    throw new Error(
      `could not acquire mailbox notification claim for ${mailboxAddress}`,
    );
  }

  async function pokeWithoutClaim(
    mailboxAddress,
    {
      targetName,
      wait = false,
      requireStableAttachments = false,
      ownershipGuard,
    } = {},
  ) {
    validateName(targetName, "target name");
    const allPendingIds = await pendingEnvelopeIds(mailboxAddress);
    const envelopes = await pendingEnvelopes(mailboxAddress, {
      requireStableAttachments,
    });
    if (envelopes.length === 0) return { status: "empty" };
    const readyIds = new Set(envelopes.map(({ envelope }) => envelope.id));
    const notification = await notificationState(mailboxAddress, allPendingIds);
    const unnotified = envelopes.filter(
      ({ envelope }) =>
        !notification.notified.has(envelope.id) &&
        !notification.unverified.has(envelope.id),
    );
    if (unnotified.length === 0) {
      const ambiguous = envelopes.find(({ envelope }) =>
        notification.unverified.has(envelope.id),
      );
      if (ambiguous) {
        const recorded = notification.outcomes.get(ambiguous.envelope.id);
        return {
          status: "unverified",
          outcome: recorded?.outcome ?? "ambiguous",
          envelopeId: ambiguous.envelope.id,
          detail:
            recorded?.detail ??
            "prior mailbox wakeup had an ambiguous side effect",
        };
      }

      return { status: "already-poked", envelopeId: envelopes.at(-1).envelope.id };
    }
    const newest = unnotified.at(-1).envelope;
    const parsedMailbox = canonicalizeMailboxAddress(mailboxAddress);

    const temporaryDirectory = join(stateRoot, "tmp");
    await mkdir(temporaryDirectory, { recursive: true, mode: 0o700 });
    const promptPath = join(
      temporaryDirectory,
      `mailbox-poke-${process.pid}-${randomBytes(4).toString("hex")}.txt`,
    );
    const marker = `[mb:${newest.id.slice(newest.id.lastIndexOf("-") + 1)}]`;
    await writeFile(promptPath, `check mailbox; skip if empty ${marker}`, {
      encoding: "utf8",
      mode: 0o600,
    });
    try {
      if (parsedMailbox.provider !== "copilot") {
        const adapter = wakeupAdapters[parsedMailbox.provider];
        if (!adapter) {
          if (
            terminalPokeCli &&
            parsedMailbox.provider !== "opencode" &&
            parsedMailbox.provider !== "agy"
          ) {
            const attemptId = await notificationAttemptId(
              mailboxAddress,
              newest.id,
            );
            await markUnverified(
              mailboxAddress,
              newest.id,
              attemptId,
              "attempting",
              `${parsedMailbox.provider} terminal fallback submission is in progress`,
            );
            try {
              const fallback = await execFileAsync(
                terminalPokeCli,
                [
                  mailboxAddress,
                  "--terminal-only",
                  "--tmux-session",
                  targetName,
                  ...(wait ? ["--wait"] : []),
                ],
                {
                  env: {
                    ...process.env,
                    MAILBOX_LOCAL_ROOT: mailboxRoot,
                    MAILBOX_STATE_ROOT: stateRoot,
                    MAILBOX_TERMINAL_RECEIPT: "1",
                  },
                  timeout: wait ? 50_000 : 20_000,
                },
              );
              if (fallback.stdout.includes("submission observed")) {
                await markNotified(mailboxAddress, [...readyIds]);
                diagnostics.log("wakeup.accepted", {
                  mailbox: mailboxAddress,
                  targetName,
                  envelopeId: newest.id,
                  delivery: "terminal-fallback",
                });
                return {
                  status: "delivered",
                  outcome: "verified",
                  envelopeId: newest.id,
                  delivery: "terminal-fallback",
                };
              }
            } catch (error) {
              const detail = [error?.stderr, error?.stdout]
                .filter(Boolean)
                .join("\n")
                .trim();
              diagnostics.log("wakeup.terminal_fallback_failed", {
                mailbox: mailboxAddress,
                targetName,
                envelopeId: newest.id,
                error: errorDetails(error),
              });
              const definitelyNoSideEffect = detail.includes(
                "disappeared before the poke could be entered",
              );
              if (
                !definitelyNoSideEffect &&
                (detail.includes("MAILBOX_TERMINAL_PHASE=SUBMITTING") ||
                  detail.includes("sent the poke"))
              ) {
                await markUnverified(
                  mailboxAddress,
                  newest.id,
                  attemptId,
                  "ambiguous",
                  detail,
                );
                return {
                  status: "unverified",
                  outcome: "ambiguous",
                  envelopeId: newest.id,
                  detail,
                };
              }
            }
            await rm(
              unverifiedNotificationPath(mailboxAddress, newest.id),
              { force: true },
            );
            return {
              status: "fallback-deferred",
              outcome: "deferred",
              envelopeId: newest.id,
              detail: `guarded terminal fallback for ${parsedMailbox.provider} did not submit`,
            };
          }
          return {
            status: "deferred",
            outcome: "deferred",
            envelopeId: newest.id,
            detail: `no ${parsedMailbox.provider} wakeup adapter is active`,
          };
        }
        const attemptId = await notificationAttemptId(mailboxAddress, newest.id);
        const wakeRequest = {
          address: localMailboxAddress(parsedMailbox.address),
          provider: parsedMailbox.provider,
          name: parsedMailbox.name,
          envelopeId: newest.id,
          attemptId,
          prompt: `check mailbox; skip if empty ${marker}`,
        };
        let prepared;
        if (typeof adapter.prepare === "function") {
          try {
            prepared = await adapter.prepare(wakeRequest);
          } catch (error) {
            const detail = `unexpected ${parsedMailbox.provider} wakeup preparation error: ${
              error?.code ?? error?.name ?? "UNKNOWN"
            }`;
            diagnostics.log("wakeup.adapter_prepare_failed", {
              mailbox: mailboxAddress,
              targetName,
              envelopeId: newest.id,
              error: errorDetails(error),
            });
            return {
              status: "deferred",
              outcome: "deferred",
              envelopeId: newest.id,
              detail,
            };
          }
          if (prepared?.outcome === "deferred") {
            diagnostics.log("wakeup.deferred", {
              mailbox: mailboxAddress,
              targetName,
              envelopeId: newest.id,
              phase: "prepare",
              detail: prepared.detail,
            });
            return {
              status: "deferred",
              outcome: "deferred",
              envelopeId: newest.id,
              ...(prepared.detail ? { detail: prepared.detail } : {}),
              ...(prepared.releaseWatcher ? { releaseWatcher: true } : {}),
            };
          }
        }
        await markUnverified(
          mailboxAddress,
          newest.id,
          attemptId,
          "attempting",
          `${parsedMailbox.provider} wakeup submission is in progress`,
        );
        let result;
        try {
          result = await adapter.wake(wakeRequest, prepared);
        } catch (error) {
          const detail = `unexpected ${parsedMailbox.provider} wakeup error: ${
            error?.code ?? error?.name ?? "UNKNOWN"
          }`;
          await markUnverified(
            mailboxAddress,
            newest.id,
            attemptId,
            "ambiguous",
            detail,
          );
          diagnostics.log("wakeup.adapter_failed", {
            mailbox: mailboxAddress,
            targetName,
            envelopeId: newest.id,
            error: errorDetails(error),
          });
          return {
            status: "unverified",
            outcome: "ambiguous",
            envelopeId: newest.id,
            detail,
          };
        }
        const outcome = result?.outcome;
        if (![
          "verified",
          "submitted",
          "held",
          "refused",
          "deferred",
          "ambiguous",
        ].includes(outcome)) {
          throw new Error(
            `${parsedMailbox.provider} wakeup adapter returned an invalid outcome`,
          );
        }
        if (outcome === "verified") {
          if (ownershipGuard && !(await ownershipGuard())) {
            return {
              status: "deferred",
              outcome: "deferred",
              envelopeId: newest.id,
              detail: "watcher generation no longer owns the mailbox lock",
              releaseWatcher: true,
            };
          }
          await markNotified(mailboxAddress, [...readyIds]);
          return {
            status: "delivered",
            outcome,
            envelopeId: newest.id,
            ...(result.detail ? { detail: result.detail } : {}),
          };
        }
        if (outcome === "deferred") {
          diagnostics.log("wakeup.deferred", {
            mailbox: mailboxAddress,
            targetName,
            envelopeId: newest.id,
            phase: "submit",
            detail: result.detail,
          });
          await rm(unverifiedNotificationPath(mailboxAddress, newest.id), {
            force: true,
          });
        }
        if (ownershipGuard && !(await ownershipGuard())) {
          return {
            status: "deferred",
            outcome: "deferred",
            envelopeId: newest.id,
            detail: "watcher generation no longer owns the mailbox lock",
            releaseWatcher: true,
          };
        }
        if (outcome !== "deferred") {
          await markNotified(
            mailboxAddress,
            envelopes
              .filter(({ envelope }) => envelope.id !== newest.id)
              .map(({ envelope }) => envelope.id),
          );
          await markUnverified(
            mailboxAddress,
            newest.id,
            attemptId,
            outcome,
            result.detail,
          );
        }
        return {
          status: outcome === "ambiguous" ? "unverified" : outcome,
          outcome,
          envelopeId: newest.id,
          ...(result.detail ? { detail: result.detail } : {}),
          ...(result.releaseWatcher ? { releaseWatcher: true } : {}),
        };
      }
      const attemptId = await notificationAttemptId(mailboxAddress, newest.id);
      const result = await runNode(
        requestCli,
        [
          "send",
          "--target-name",
          targetName,
          "--prompt-file",
          promptPath,
          "--mode",
          "immediate",
          "--dedupe-key",
          `mailbox:immediate-v3:${mailboxAddress}:${newest.id}:${attemptId}`,
          "--timeout",
          wait ? "35" : "20",
        ],
        {},
      );
      const receipt = receiptFromOutput(result.stdout);
      const accepted = ["idle", "steering"].includes(receipt?.result?.delivery);
      if (result.code === 0 && accepted) {
        await markNotified(mailboxAddress, [...readyIds]);
        diagnostics.log("wakeup.accepted", {
          mailbox: mailboxAddress,
          targetName,
          envelopeId: newest.id,
        });
        return { status: "delivered", envelopeId: newest.id };
      }
      const terminalFallbackEligible =
        receipt?.terminalFallbackEligible === true &&
        receipt.tmuxSession === targetName &&
        typeof receipt.sessionId === "string" &&
        typeof receipt.generation === "string" &&
        Number.isInteger(receipt.hostPid);
      if (terminalFallbackEligible && terminalPokeCli) {
        try {
          const fallback = await execFileAsync(
            terminalPokeCli,
            [
              targetName,
              "--terminal-only",
              "--expected-session-id",
              receipt.sessionId,
              "--expected-generation",
              receipt.generation,
              "--expected-host-pid",
              String(receipt.hostPid),
            ],
            {
              env: {
                ...process.env,
                MAILBOX_LOCAL_ROOT: mailboxRoot,
                MAILBOX_STATE_ROOT: stateRoot,
              },
              timeout: wait ? 35_000 : 20_000,
            },
          );
          if (fallback.stdout.includes("submission observed")) {
            await markNotified(mailboxAddress, [...readyIds]);
            diagnostics.log("wakeup.accepted", {
              mailbox: mailboxAddress,
              targetName,
              envelopeId: newest.id,
              delivery: "terminal-fallback",
            });
            return {
              status: "delivered",
              envelopeId: newest.id,
              delivery: "terminal-fallback",
            };
          }
        } catch (error) {
          diagnostics.log("wakeup.terminal_fallback_failed", {
            mailbox: mailboxAddress,
            targetName,
            envelopeId: newest.id,
            error: errorDetails(error),
          });
        }
      }
      const explicitAmbiguity =
        /"ambiguousSideEffect":true/.test(`${result.stdout}\n${result.stderr}`) ||
        /"delivery":"unconfirmed"/.test(`${result.stdout}\n${result.stderr}`);
      if (explicitAmbiguity) {
        await markUnverified(
          mailboxAddress,
          newest.id,
          attemptId,
          "ambiguous",
          (result.stderr || result.stdout).trim(),
        );
      }
      const targetUnavailable =
        result.code === 64 &&
        result.stderr.includes("no fresh session-control instance");
      diagnostics.log(targetUnavailable ? "wakeup.no_active_session" : "wakeup.unverified", {
        mailbox: mailboxAddress,
        targetName,
        envelopeId: newest.id,
        requestExitCode: result.code,
        requestSignal: result.signal,
        error: result.stderr ? { message: result.stderr.trim() } : undefined,
      });
      return {
        status: targetUnavailable ? "no-active-copilot" : "unverified",
        outcome: targetUnavailable ? "deferred" : "ambiguous",
        envelopeId: newest.id,
        detail: (result.stderr || result.stdout).trim(),
      };
    } finally {
      await rm(promptPath, { force: true });
    }
  }

  async function poke(
    address,
    {
      targetName = parseMailboxAddress(address).name,
      wait = false,
      requireStableAttachments = false,
      ownershipGuard,
    } = {},
  ) {
    const mailboxAddress = requireLocalAddress(address).address;
    validateName(targetName, "target name");
    const release = await acquireNotificationClaim(mailboxAddress);
    if (!release) {
      diagnostics.log("wakeup.in_progress", { mailbox: mailboxAddress });
      return { status: "in-progress" };
    }
    try {
      return await pokeWithoutClaim(mailboxAddress, {
        targetName,
        wait,
        requireStableAttachments,
        ownershipGuard,
      });
    } finally {
      await release();
    }
  }

  async function acquireWatcher(address, generation, signal) {
    const mailboxAddress = parseMailboxAddress(address).address;
    const path = join(
      stateRoot,
      "watchers",
      `${mailboxPathKey(mailboxAddress)}.lock`,
    );
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    for (;;) {
      try {
        const handle = await open(path, "wx", 0o600);
        const owner = {
          pid: process.pid,
          address: mailboxAddress,
          ...(generation ? { generation } : {}),
          startedAt: new Date().toISOString(),
        };
        await handle.writeFile(
          `${JSON.stringify(owner)}\n`,
        );
        await handle.close();
        const owns = async () => {
          try {
            const current = JSON.parse(await readFile(path, "utf8"));
            return (
              current.pid === owner.pid &&
              current.generation === owner.generation
            );
          } catch {
            return false;
          }
        };
        const removeLockOnExit = () => {
          try {
            const current = JSON.parse(readFileSync(path, "utf8"));
            if (
              current.pid === owner.pid &&
              current.generation === owner.generation
            ) {
              rmSync(path, { force: true });
            }
          } catch {}
        };
        process.once("exit", removeLockOnExit);
        return {
          acting: true,
          owns,
          release: async () => {
            process.removeListener("exit", removeLockOnExit);
            if (await pathExists(path) && (await owns())) {
              await rm(path, { force: true });
            }
          },
        };
      } catch (error) {
        if (error?.code !== "EEXIST") throw error;
        let owner;
        try {
          owner = JSON.parse(await readFile(path, "utf8"));
        } catch {
          owner = undefined;
        }
        if (owner?.pid) {
          try {
            process.kill(owner.pid, 0);
            if (generation && owner.generation === generation) {
              return { acting: false, release: async () => {}, owns: async () => false };
            }
            if (generation) {
              if (signal?.aborted) {
                return { acting: false, release: async () => {}, owns: async () => false };
              }
              await sleep(100);
              continue;
            }
            throw new Error(
              `mailbox watcher for ${mailboxAddress} is already running as pid ${owner.pid}`,
            );
          } catch (ownerError) {
            if (ownerError?.code === "EPERM") {
              throw new Error(
                `mailbox watcher for ${mailboxAddress} is already running as pid ${owner.pid}`,
              );
            }
            if (ownerError?.code !== "ESRCH") throw ownerError;
          }
        }
        await rm(path, { force: true });
      }
    }
  }

  async function watch(
    address,
    {
      targetName = parseMailboxAddress(address).name,
      intervalMs = 2_000,
      once = false,
      signal,
      generation,
    } = {},
  ) {
    const parsedAddress = requireWatchAddress(address);
    const mailboxAddress = parsedAddress.address;
    validateName(targetName, "target name");
    if (!Number.isFinite(intervalMs) || intervalMs < 100) {
      throw new Error("watch interval must be at least 100 ms");
    }
    const lock = await acquireWatcher(mailboxAddress, generation, signal);
    if (!lock.acting) return;
    diagnostics.log("watcher.started", {
      mailbox: mailboxAddress,
      targetName,
      intervalMs,
    });
    try {
      do {
        try {
          await flushRemoteOutbox();
          let result;
          if (parsedAddress.machine) {
            const imported = await importRemote(mailboxAddress);
            if (imported > 0) {
              result = await poke(localMailboxAddress(mailboxAddress), {
                targetName,
                requireStableAttachments: true,
                ownershipGuard: lock.owns,
              });
            }
          } else {
            result = await poke(mailboxAddress, {
              targetName,
              requireStableAttachments: true,
              ownershipGuard: lock.owns,
            });
          }
          if (result?.releaseWatcher) break;
        } catch (error) {
          diagnostics.log("watcher.poll_failed", {
            mailbox: mailboxAddress,
            targetName,
            error: errorDetails(error),
          });
        }
        if (once) break;
        await new Promise((resolve) => {
          const onAbort = () => {
            clearTimeout(timer);
            resolve();
          };
          const timer = setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
          }, intervalMs);
          signal?.addEventListener("abort", onAbort, { once: true });
        });
      } while (!signal?.aborted);
    } finally {
      await lock.release();
      diagnostics.log("watcher.stopped", {
        mailbox: mailboxAddress,
        targetName,
      });
    }
  }

  return {
    mailboxRoot,
    machineName,
    remoteMailboxRoot,
    stateRoot,
    acknowledge,
    acknowledgeLocal,
    check,
    checkLocal,
    flushRemoteOutbox,
    localAddresses,
    mailboxRootFor,
    watchAddresses,
    importRemote,
    list,
    poke,
    read,
    readLocal,
    resumeHint,
    send,
    watch,
  };
}

export function createConfiguredMailbox(options = {}) {
  const configuration = readMailboxConfiguration(
    options.configPath ?? defaultMailboxConfigPath(),
  );
  const mailboxRoot =
    options.mailboxRoot ??
    process.env.MAILBOX_LOCAL_ROOT ??
    process.env.MAILBOX_ROOT ??
    join(homedir(), ".copilot", "mailbox");
  const stateRoot =
    options.stateRoot ??
    process.env.MAILBOX_STATE_ROOT ??
    join(homedir(), ".copilot", "mailbox-state");
  const remoteMailboxRoot =
    options.remoteMailboxRoot === null
      ? undefined
      : options.remoteMailboxRoot ??
        process.env.MAILBOX_REMOTE_ROOT ??
        configuration?.remoteMailboxRoot;
  const machineName =
    options.machineName === null
      ? undefined
      : options.machineName ??
        process.env.COPILOT_AGENT_MACHINE ??
        configuration?.machineName;

  validateDisjointRoots(mailboxRoot, stateRoot, remoteMailboxRoot);
  return createMailbox({
    ...options,
    mailboxRoot,
    stateRoot,
    remoteMailboxRoot: remoteMailboxRoot ?? null,
    machineName: machineName ?? null,
  });
}
