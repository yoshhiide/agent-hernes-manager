import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";

const validator = path.resolve(import.meta.dirname, "validate.mjs");
const manifest = `id: workflow-sample
kind: skill
version: 1.0.0
description: 検証用 skill。
provenance: { sourceId: local, sourceRef: abc123, license: MIT }
compatibility: { codex: ">=1.0.0" }
dependencies: []
capabilities: []
install: { scopes: [project] }
entrypoint: SKILL.md
agentsMdRecommendations:
  - id: sample-workflow
    title: テスト用の利用導線
    useWhen: テスト用 skill を呼び出すとき。
    entrypoints: [{ kind: skill, id: workflow-sample, label: $workflow-sample }]
    content: |-
      ## テスト用 skill
      \`$workflow-sample\` skill を使用する。
`;
async function fixture(content = manifest) {
  const root = await mkdtemp(path.join(tmpdir(), "agent-harness-manager-"));
  await mkdir(path.join(root, "catalog"), { recursive: true });
  await mkdir(path.join(root, "skills", "codex", "workflow-sample"), { recursive: true });
  await writeFile(path.join(root, "catalog", "naming.yaml"), "prefixes:\n  skill: [workflow-]\n");
  await writeFile(path.join(root, "skills", "codex", "workflow-sample", "skill.yaml"), content);
  return root;
}
async function subagentFixture({ model = "gpt-5.6-terra" } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), "agent-harness-manager-subagent-")); const dir = path.join(root, "subagents", "task-sample");
  await mkdir(path.join(root, "catalog"), { recursive: true }); await mkdir(dir, { recursive: true });
  await writeFile(path.join(root, "catalog", "naming.yaml"), "prefixes:\n  subagent: [task-]\n");
  await writeFile(path.join(root, "catalog", "model-profiles.yaml"), "profiles:\n  terra-max:\n    model: gpt-5.6-terra\n    reasoningEffort: max\n    allowedUses: [planning]\n");
  await writeFile(path.join(dir, "subagent.yaml"), "id: task-sample\nkind: subagent\nversion: 1.0.0\ndescription: テスト用 subagent。\nprovenance: { sourceId: local, sourceRef: test, license: UNLICENSED }\ncompatibility: { codex: \">=1.0.0\" }\ndependencies: []\ncapabilities: []\ninstall: { scopes: [user, project] }\nrole: role.md\ncodexConfig: codex-agent.toml\nexecution: { profile: terra-max, purpose: planning, model: gpt-5.6-terra, reasoningEffort: max }\n");
  await writeFile(path.join(dir, "codex-agent.toml"), `name = "task-sample"\ndescription = "テスト"\nmodel = "${model}"\nmodel_reasoning_effort = "max"\ndeveloper_instructions = "テスト"\n`);
  return root;
}
async function importedSkillFixture(packaged) {
  const root = await mkdtemp(path.join(tmpdir(), "agent-harness-manager-imported-")); const skill = path.join(root, "skills", "codex", "workflow-sample");
  await mkdir(path.join(root, "catalog"), { recursive: true }); await mkdir(skill, { recursive: true });
  await writeFile(path.join(root, "catalog", "naming.yaml"), "prefixes:\n  skill: [workflow-]\n  plugin: [bundle-]\n");
  await writeFile(path.join(skill, "skill.yaml"), manifest.replace("sourceId: local, sourceRef: abc123, license: MIT", "sourceId: imported, sourceRef: abc123, license: UNLICENSED"));
  if (packaged) { const plugin = path.join(root, "plugins", "bundle-sample"); await mkdir(plugin, { recursive: true }); await writeFile(path.join(plugin, "harness.yaml"), "id: bundle-sample\nkind: plugin\nversion: 1.0.0\ndescription: テスト用 plugin。\nprovenance: { sourceId: imported, sourceRef: abc123, license: UNLICENSED }\ncompatibility: { codex: \">=1.0.0\" }\ndependencies: [workflow-sample]\ncapabilities: []\ninstall: { scopes: [user, project] }\npluginManifest: .codex-plugin/plugin.json\n"); }
  return root;
}
test("有効な manifest を受け入れる", async () => {
  const root = await fixture();
  try {
    const result = spawnSync(process.execPath, [validator], { env: { ...process.env, AGENT_HARNESS_MANAGER_ROOT: root }, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  }
  finally { await rm(root, { recursive: true }); }
});
test("由来が欠落した manifest を拒否する", async () => {
  const root = await fixture(manifest.replace("sourceId: local, ", ""));
  try { assert.equal(spawnSync(process.execPath, [validator], { env: { ...process.env, AGENT_HARNESS_MANAGER_ROOT: root } }).status, 1); }
  finally { await rm(root, { recursive: true }); }
});
test("AGENTS.md の推奨追記に絶対パスを含めることを拒否する", async () => {
  const root = await fixture(manifest.replace("$workflow-sample", "/tmp/workflow-sample"));
  try { assert.equal(spawnSync(process.execPath, [validator], { env: { ...process.env, AGENT_HARNESS_MANAGER_ROOT: root } }).status, 1); }
  finally { await rm(root, { recursive: true }); }
});
test("subagent のモデル／Effort profile 不整合を拒否する", async () => {
  const root = await subagentFixture({ model: "gpt-5.6-sol" });
  try { assert.equal(spawnSync(process.execPath, [validator], { env: { ...process.env, AGENT_HARNESS_MANAGER_ROOT: root } }).status, 1); }
  finally { await rm(root, { recursive: true }); }
});
test("外部取り込みコンポーネントは plugin 導入単位を必要とする", async () => {
  const unpackaged = await importedSkillFixture(false); const packaged = await importedSkillFixture(true);
  try {
    assert.equal(spawnSync(process.execPath, [validator], { env: { ...process.env, AGENT_HARNESS_MANAGER_ROOT: unpackaged } }).status, 1);
    assert.equal(spawnSync(process.execPath, [validator], { env: { ...process.env, AGENT_HARNESS_MANAGER_ROOT: packaged } }).status, 0);
  } finally { await rm(unpackaged, { recursive: true }); await rm(packaged, { recursive: true }); }
});
test("AGENTS.md の推奨入口は依存グラフ外を参照できない", async () => {
  const root = await importedSkillFixture(true); const other = path.join(root, "skills", "codex", "workflow-other"); const plugin = path.join(root, "plugins", "bundle-sample", "harness.yaml");
  try {
    await mkdir(other, { recursive: true }); await writeFile(path.join(other, "skill.yaml"), manifest.replaceAll("workflow-sample", "workflow-other"));
    await writeFile(plugin, `id: bundle-sample\nkind: plugin\nversion: 1.0.0\ndescription: テスト用 plugin。\nprovenance: { sourceId: imported, sourceRef: abc123, license: UNLICENSED }\ncompatibility: { codex: ">=1.0.0" }\ndependencies: [workflow-sample]\ncapabilities: []\ninstall: { scopes: [user, project] }\npluginManifest: .codex-plugin/plugin.json\nagentsMdRecommendations:\n  - id: unrelated-entrypoint\n    title: 無関係な入口\n    useWhen: テスト時。\n    entrypoints: [{ kind: skill, id: workflow-other }]\n    content: |-\n      ## テスト\n      \`$workflow-other\` skill を使用する。\n`);
    assert.equal(spawnSync(process.execPath, [validator], { env: { ...process.env, AGENT_HARNESS_MANAGER_ROOT: root } }).status, 1);
  } finally { await rm(root, { recursive: true }); }
});
