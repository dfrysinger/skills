// Google Antigravity CLI (`agy`) native mailbox wakeup adapter.
//
// Delivers the fixed mailbox wakeup prompt to a live Antigravity conversation
// via `agy agentapi send-message`, using the session's local Language Server
// environment (`ANTIGRAVITY_LS_ADDRESS` and `ANTIGRAVITY_CSRF_TOKEN`).
//
// Secret handling: ANTIGRAVITY_CSRF_TOKEN is inherited only via environment
// variables into the child process. It is never placed in argv, results,
// details, errors, logs, or files. Failure details are fixed strings plus an
// allowlisted error code.
import { execFile as nodeExecFile } from "node:child_process";
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import http from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { canonicalizeMailboxAddress } from "./mailbox-core.mjs";

const execFileAsync = promisify(nodeExecFile);

export const AGY_PROVIDER = "agy";
export const AGY_ENV = Object.freeze({
  selfAddress: "MAILBOX_SELF_ADDRESS",
  lsAddress: "ANTIGRAVITY_LS_ADDRESS",
  csrfToken: "ANTIGRAVITY_CSRF_TOKEN",
  conversationId: "ANTIGRAVITY_CONVERSATION_ID",
  agentapiExe: "ANTIGRAVITY_AGENTAPI_EXE",
});

const DEFAULT_SEND_TIMEOUT_MS = 15_000;
const DEFAULT_HEALTH_TIMEOUT_MS = 3_000;
const TERMINAL_ERROR_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "EHOSTUNREACH"]);

export class AgyEnvironmentError extends Error {
  constructor(message) {
    super(message);
    this.name = "AgyEnvironmentError";
  }
}

export function agySessionGeneration(lsAddress, conversationId) {
  if (typeof lsAddress !== "string" || !lsAddress.trim()) {
    throw new AgyEnvironmentError(`${AGY_ENV.lsAddress} must be a non-empty string`);
  }
  if (typeof conversationId !== "string" || !conversationId.trim()) {
    throw new AgyEnvironmentError(`${AGY_ENV.conversationId} must be a non-empty string`);
  }
  return createHash("sha256")
    .update(`${lsAddress.trim()}\0${conversationId.trim()}`, "utf8")
    .digest("hex");
}

function sanitizeConversationId(value) {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || !/^[A-Za-z0-9._-]{1,128}$/.test(trimmed)) return undefined;
  return trimmed;
}

// Validates the inherited environment. Errors name variables, never values.
export function readAgyEnvironment(env = process.env, { conversationId: explicitConversationId } = {}) {
  const resolvedConversationId = sanitizeConversationId(
    explicitConversationId ?? env[AGY_ENV.conversationId],
  );
  const missing = [];
  if (typeof env[AGY_ENV.selfAddress] !== "string" || !env[AGY_ENV.selfAddress]) {
    missing.push(AGY_ENV.selfAddress);
  }
  if (typeof env[AGY_ENV.lsAddress] !== "string" || !env[AGY_ENV.lsAddress]) {
    missing.push(AGY_ENV.lsAddress);
  }
  if (typeof env[AGY_ENV.csrfToken] !== "string" || !env[AGY_ENV.csrfToken]) {
    missing.push(AGY_ENV.csrfToken);
  }
  if (!resolvedConversationId) {
    missing.push(AGY_ENV.conversationId);
  }
  if (missing.length > 0) {
    throw new AgyEnvironmentError(`missing required environment: ${missing.join(", ")}`);
  }
  let address;
  try {
    address = canonicalizeMailboxAddress(env[AGY_ENV.selfAddress]);
  } catch {
    throw new AgyEnvironmentError(`${AGY_ENV.selfAddress} is not a valid mailbox address`);
  }
  if (address.provider !== AGY_PROVIDER || address.machine !== undefined) {
    throw new AgyEnvironmentError(
      `${AGY_ENV.selfAddress} must be a local agy:<name> address`,
    );
  }
  const lsAddress = env[AGY_ENV.lsAddress].trim();
  if (!/^[A-Za-z0-9._:-]+$/.test(lsAddress)) {
    throw new AgyEnvironmentError(`${AGY_ENV.lsAddress} has an invalid host:port format`);
  }
  return {
    address: address.address,
    name: address.name,
    lsAddress,
    csrfToken: env[AGY_ENV.csrfToken],
    conversationId: resolvedConversationId,
    agentapiExe:
      typeof env[AGY_ENV.agentapiExe] === "string" && env[AGY_ENV.agentapiExe].trim()
        ? env[AGY_ENV.agentapiExe].trim()
        : "agy",
  };
}

function safeErrorCode(error) {
  const code = error?.code;
  if (typeof code === "string" && /^[A-Z][A-Z0-9_]{1,40}$/.test(code)) return code;
  if (typeof code === "number" && Number.isInteger(code)) return `EXIT_${code}`;
  return "UNKNOWN";
}

function looksDisconnected(error) {
  const code = safeErrorCode(error);
  if (TERMINAL_ERROR_CODES.has(code)) return true;
  const stderr = typeof error?.stderr === "string" ? error.stderr : "";
  return /connection refused|ECONNREFUSED|no such host|conversation not found/i.test(stderr);
}

const result = (outcome, detail, releaseWatcher = false) =>
  releaseWatcher ? { outcome, detail, releaseWatcher: true } : { outcome, detail };

export function checkAgyServerAlive(lsAddress, { timeoutMs = DEFAULT_HEALTH_TIMEOUT_MS } = {}) {
  return new Promise((resolveAlive) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolveAlive(value);
    };
    let req;
    try {
      req = http.get(`http://${lsAddress}/healthz`, { timeout: timeoutMs }, (res) => {
        res.resume();
        finish(res.statusCode !== undefined && res.statusCode < 500);
      });
    } catch {
      finish(false);
      return;
    }
    req.on("timeout", () => {
      req.destroy();
      finish(false);
    });
    req.on("error", () => finish(false));
  });
}

export function createAgyWakeupAdapter({
  address,
  lsAddress,
  csrfToken,
  conversationId,
  agentapiExe = "agy",
  execFile = execFileAsync,
  checkAlive = checkAgyServerAlive,
  sendTimeoutMs = DEFAULT_SEND_TIMEOUT_MS,
  baseEnv = process.env,
}) {
  if (typeof csrfToken !== "string" || csrfToken === "") {
    throw new AgyEnvironmentError(`${AGY_ENV.csrfToken} is required`);
  }
  agySessionGeneration(lsAddress, conversationId);

  return {
    async wake(request) {
      if (request?.provider !== AGY_PROVIDER || request.address !== address) {
        return result("deferred", "agy adapter is bound to a different mailbox address");
      }
      if (typeof request.prompt !== "string" || request.prompt === "") {
        return result("deferred", "wakeup prompt must be a non-empty string");
      }
      const alive = await checkAlive(lsAddress);
      if (!alive) {
        return result("deferred", "agy language server is no longer reachable", true);
      }

      const content =
        `${request.prompt}\n` +
        `This Agent Stack session uses ${address}. ` +
        `Run mailbox check, read, and ack (with --name ${address} if MAILBOX_SELF_ADDRESS is unset).`;

      try {
        await execFile(
          agentapiExe,
          ["agentapi", "send-message", "--title", "Mailbox", conversationId, content],
          {
            timeout: sendTimeoutMs,
            windowsHide: true,
            env: {
              ...baseEnv,
              [AGY_ENV.lsAddress]: lsAddress,
              [AGY_ENV.csrfToken]: csrfToken,
              [AGY_ENV.conversationId]: conversationId,
            },
          },
        );
        return result(
          "submitted",
          "agy agentapi send-message delivered mailbox wakeup to conversation",
        );
      } catch (error) {
        if (looksDisconnected(error)) {
          return result("deferred", "agy language server unavailable during wakeup", true);
        }
        return result(
          "deferred",
          `agy agentapi send-message failed: ${safeErrorCode(error)}`,
        );
      }
    },
  };
}

export function isMainModule(importMetaUrl, argvPath = process.argv[1]) {
  if (!argvPath) return false;
  try {
    return realpathSync(resolve(argvPath)) === realpathSync(fileURLToPath(importMetaUrl));
  } catch {
    return false;
  }
}
