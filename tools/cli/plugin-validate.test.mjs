import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";

const validator = path.resolve(import.meta.dirname, "plugin-validate.mjs");
async function fixture(valid = true) {
  const root = await mkdtemp(path.join(tmpdir(), "agent-harness-manager-plugin-")); const plugin = path.join(root, "plugins", "sample-plugin");
  await mkdir(path.join(plugin, ".codex-plugin"), { recursive: true }); await mkdir(path.join(plugin, "skills"), { recursive: true }); await mkdir(path.join(root, ".agents", "plugins"), { recursive: true });
  await writeFile(path.join(plugin, ".codex-plugin", "plugin.json"), JSON.stringify({ name: valid ? "sample-plugin" : "other", version: "1.0.0", description: "テスト", skills: "./skills/" }));
  await writeFile(path.join(root, ".agents", "plugins", "marketplace.json"), JSON.stringify({ name: "test", plugins: [{ name: "sample-plugin", source: { source: "local", path: "./plugins/sample-plugin" }, policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" }, category: "Productivity" }] }));
  return root;
}
test("有効な plugin と marketplace を受け入れる", async () => { const root = await fixture(); try { assert.equal(spawnSync(process.execPath, [validator], { env: { ...process.env, AGENT_HARNESS_MANAGER_ROOT: root } }).status, 0); } finally { await rm(root, { recursive: true }); } });
test("plugin 名の不一致を拒否する", async () => { const root = await fixture(false); try { assert.equal(spawnSync(process.execPath, [validator], { env: { ...process.env, AGENT_HARNESS_MANAGER_ROOT: root } }).status, 1); } finally { await rm(root, { recursive: true }); } });
