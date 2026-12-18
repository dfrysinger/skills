#!/usr/bin/env node

import { lstat, readlink, readdir, readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";

import { loadConfig, resolveRepoRoot } from "./packaging/config.mjs";

const root = await resolveRepoRoot();
const config = await loadConfig(root);

async function readJson(path) {
  return JSON.parse(await readFile(resolve(root, path), "utf8"));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
};

function assertParsableFrontmatter(frontmatter, label) {
  const lines = frontmatter.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const match = /^([A-Za-z0-9_-]+):[ \t]+(.*)$/.exec(line);
    if (!match) continue;
    const value = match[2];
    if (/^["'>|]/.test(value)) continue;
    assert(
      !/:\s/.test(value),
      `${label} frontmatter key "${match[1]}" has an unquoted value containing ": ", which breaks YAML parsing and silently unloads the skill`,
    );
  }
}

function hasNonEmptyFrontmatterField(frontmatter, field) {
  const lines = frontmatter.split("\n");
  const index = lines.findIndex((line) => line.startsWith(`${field}:`));
  if (index === -1) return false;
  const value = lines[index].slice(field.length + 1).trim();
  if (/^[>|][+-]?$/.test(value)) {
    const block = [];
    for (const line of lines.slice(index + 1)) {
      if (!/^[ \t]/.test(line)) break;
      block.push(line.trim());
    }
    return block.join(" ").trim().length > 0;
  }
  return value !== "" && value !== "\"\"" && value !== "''";
}

const grokMarketplacePath = config.emit.grokMarketplace ?? ".grok-plugin/marketplace.json";
const grokPluginDirectory = config.emit.grokPluginDirectory ?? `plugins/${config.name}`;
const grokPluginPath =
  config.emit.grokPlugin ?? `${grokPluginDirectory}/.grok-plugin/plugin.json`;
const antigravityPluginPath = config.emit.antigravityPlugin;
const [
  copilotPlugin,
  claudePlugin,
  claudeMarketplace,
  codexPlugin,
  codexMarketplace,
  grokPluginManifest,
  grokMarketplace,
  antigravityPluginManifest,
] = await Promise.all([
  readJson(config.emit.copilotPlugin),
  readJson(config.emit.claudePlugin),
  readJson(config.emit.claudeMarketplace),
  readJson(config.emit.codexPlugin),
  readJson(config.emit.copilotMarketplace),
  readJson(grokPluginPath),
  readJson(grokMarketplacePath),
  antigravityPluginPath ? readJson(antigravityPluginPath) : Promise.resolve(null),
]);

// Taken from the repo's own config rather than hardcoded, so this validator
// serves any repo that carries a packaging.config.json.
const expectedName = config.name;
const expectedSkillsPath = "./skills/";

for (const [label, manifest] of [
  ["Copilot plugin", copilotPlugin],
  ["Claude plugin", claudePlugin],
  ["Codex plugin", codexPlugin],
  ["Grok plugin", grokPluginManifest],
  ...(antigravityPluginManifest ? [["Antigravity plugin", antigravityPluginManifest]] : []),
]) {
  assert(manifest.name === expectedName, `${label} name must be ${expectedName}`);
  assert(
    manifest.version === claudePlugin.version,
    `${label} version must match the Claude plugin version`,
  );
  assert(
    manifest.description === claudePlugin.description,
    `${label} description must match the Claude plugin description`,
  );
}

assert(codexPlugin.skills === expectedSkillsPath, "Codex plugin must expose ./skills/");
if (antigravityPluginManifest && config.repository) {
  assert(
    antigravityPluginManifest.repository === config.repository,
    "Antigravity plugin repository must match packaging.config.json",
  );
}
assert(
  claudeMarketplace.name === expectedName,
  "Claude marketplace name must match the plugin name",
);
assert(
  claudeMarketplace.metadata?.version === claudePlugin.version,
  "Claude marketplace version must match the plugin version",
);
assert(
  claudeMarketplace.metadata?.description === claudePlugin.description,
  "Claude marketplace description must match the plugin description",
);

const claudeMarketplacePlugin = claudeMarketplace.plugins?.find(
  ({ name }) => name === expectedName,
);
assert(claudeMarketplacePlugin, "Claude marketplace must expose the plugin");
assert(
  claudeMarketplacePlugin.version === claudePlugin.version,
  "Claude marketplace plugin version must match the plugin version",
);
assert(
  claudeMarketplacePlugin.description === claudePlugin.description,
  "Claude marketplace plugin description must match the plugin description",
);
assert(
  claudeMarketplacePlugin.source === "./",
  "Claude marketplace plugin source must be ./",
);

assert(
  codexMarketplace.name === expectedName,
  "Codex marketplace name must match the plugin name",
);
const codexMarketplacePlugin = codexMarketplace.plugins?.find(
  ({ name }) => name === expectedName,
);
assert(codexMarketplacePlugin, "Codex marketplace must expose the plugin");
assert(
  codexMarketplacePlugin.source?.source === "local" &&
    codexMarketplacePlugin.source.path === "./",
  "Codex marketplace plugin source must be local ./",
);
assert(
  codexMarketplacePlugin.policy?.installation === "AVAILABLE" &&
    codexMarketplacePlugin.policy.authentication === "ON_INSTALL",
  "Codex marketplace plugin policy must be AVAILABLE/ON_INSTALL",
);
assert(
  codexMarketplacePlugin.category === "Productivity",
  "Codex marketplace plugin category must be Productivity",
);

assert(
  grokMarketplace.name === expectedName,
  "Grok marketplace name must match the plugin name",
);
assert(
  grokMarketplace.description === claudePlugin.description,
  "Grok marketplace description must match the plugin description",
);
const grokMarketplacePlugin = grokMarketplace.plugins?.find(
  ({ name }) => name === expectedName,
);
assert(grokMarketplacePlugin, "Grok marketplace must expose the plugin");
assert(
  grokMarketplacePlugin.version === claudePlugin.version,
  "Grok marketplace plugin version must match the plugin version",
);
assert(
  grokMarketplacePlugin.description === claudePlugin.description,
  "Grok marketplace plugin description must match the plugin description",
);
assert(
  grokMarketplacePlugin.source === `./${grokPluginDirectory}`,
  `Grok marketplace plugin source must be ./${grokPluginDirectory}`,
);
const grokSkillsLink = resolve(root, grokPluginDirectory, "skills");
const grokSkillsStat = await lstat(grokSkillsLink);
assert(
  grokSkillsStat.isSymbolicLink(),
  `${grokPluginDirectory}/skills must be a symlink to the shared skills tree`,
);
assert(
  (await readlink(grokSkillsLink)) === "../../skills",
  `${grokPluginDirectory}/skills must point at ../../skills`,
);

const skillDirectories = (await readdir(resolve(root, "skills"), {
  withFileTypes: true,
}))
  .filter(
    (entry) =>
      entry.isDirectory() &&
      !entry.name.startsWith(".") &&
      !entry.name.startsWith("_"),
  )
  .map((entry) => entry.name)
  .sort();
const listedSkills = [...claudePlugin.skills].sort();
assert(
  JSON.stringify(listedSkills) ===
    JSON.stringify(skillDirectories.map((directory) => `./skills/${directory}`)),
  "Claude plugin skills must list every direct skills/ directory",
);
const copilotSkills = [...copilotPlugin.skills].sort();
// Per-host exclusions are declared, not hardcoded: rubber-duck is excluded
// from Copilot because Copilot ships it as a built-in agent, and a manifest
// that listed it would shadow the built-in.
const copilotExclusions = new Set(config.hostExclusions?.copilot ?? []);
const expectedCopilotSkills = skillDirectories
  .filter((directory) => !copilotExclusions.has(directory))
  .map((directory) => `./skills/${directory}`);
assert(
  JSON.stringify(copilotSkills) === JSON.stringify(expectedCopilotSkills),
  `Copilot plugin skills must list every direct skills/ directory except: ${[...copilotExclusions].join(", ") || "(none)"}`,
);
assert(
  copilotPlugin.extensions === config.copilotExtensions,
  "Copilot plugin extensions must match packaging.config.json",
);
for (const excluded of copilotExclusions) {
  assert(
    skillDirectories.includes(excluded),
    `hostExclusions.copilot lists "${excluded}", which is not a skills/ directory`,
  );
}
for (const directory of skillDirectories) {
  const skillContent = await readFile(
    resolve(root, "skills", directory, "SKILL.md"),
    "utf8",
  );
  assert(
    (await stat(resolve(root, "skills", directory, "SKILL.md"))).isFile(),
    `skills/${directory} must contain SKILL.md`,
  );
  const frontmatter = skillContent.match(/^---\n([\s\S]*?)\n---\n/);
  assert(frontmatter, `skills/${directory}/SKILL.md must start with frontmatter`);
  assert(
    new RegExp(`^name:\\s*${directory.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "m")
      .test(frontmatter[1]),
    `skills/${directory}/SKILL.md name must match its directory`,
  );
  assert(
    hasNonEmptyFrontmatterField(frontmatter[1], "description"),
    `skills/${directory}/SKILL.md must have a non-empty description`,
  );
  assertParsableFrontmatter(frontmatter[1], `skills/${directory}/SKILL.md`);
}

console.log("Plugin manifests are consistent.");
