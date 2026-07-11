import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { applyPlan, plan } from "./harness.mjs";

const manifest = `id: workflow-sample
kind: skill
version: 1.0.0
description: 計画テスト用 skill。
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
async function fixture() { const root = await mkdtemp(path.join(tmpdir(), "agent-harness-manager-")); const target = await mkdtemp(path.join(tmpdir(), "agent-target-")); const dir = path.join(root, "skills", "codex", "workflow-sample"); await mkdir(dir, { recursive: true }); await writeFile(path.join(dir, "skill.yaml"), manifest); await writeFile(path.join(dir, "SKILL.md"), "---\nname: sample\ndescription: sample\n---\n"); return { root, target }; }
test("dry-run は導入先を変更せず、適用後は冪等になる", async () => {
  const { root, target } = await fixture();
  try {
    const first = await plan(root, target, "project", ["workflow-sample"]);
    assert.equal(first.operations[0].status, "copy"); await assert.rejects(() => readFile(path.join(target, ".agents/skills/workflow-sample/SKILL.md")));
    assert.equal(first.components[0].agentsMdRecommendations[0].id, "sample-workflow");
    await applyPlan(first); assert.match(await readFile(path.join(target, ".agents/skills/workflow-sample/SKILL.md"), "utf8"), /name: sample/);
    const second = await plan(root, target, "project", ["workflow-sample"]); assert.ok(second.operations.every((operation) => operation.status === "skip"));
  } finally { await rm(root, { recursive: true }); await rm(target, { recursive: true }); }
});
test("管理外の既存ファイルは競合にする", async () => {
  const { root, target } = await fixture();
  try { const file = path.join(target, ".agents/skills/workflow-sample/SKILL.md"); await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, "利用者の内容\n"); const result = await plan(root, target, "project", ["workflow-sample"]); assert.equal(result.operations[0].status, "conflict"); }
  finally { await rm(root, { recursive: true }); await rm(target, { recursive: true }); }
});
test("競合時は保持、置き換え、マージ候補作成を明示的に選べる", async () => {
  const destination = ".agents/skills/workflow-sample/SKILL.md";
  for (const action of ["keep", "replace", "merge"]) {
    const { root, target } = await fixture();
    try {
      const file = path.join(target, destination); await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, "利用者の内容\n");
      const result = await plan(root, target, "project", ["workflow-sample"], { [destination]: action });
      assert.equal(result.operations[0].status, action);
      await applyPlan(result);
      if (action === "keep") {
        assert.equal(await readFile(file, "utf8"), "利用者の内容\n");
        await assert.rejects(() => readFile(path.join(target, ".agent-harness.lock.json")));
      } else if (action === "replace") {
        assert.match(await readFile(file, "utf8"), /name: sample/);
        assert.match(await readFile(path.join(target, ".agent-harness.lock.json"), "utf8"), /workflow-sample/);
      } else {
        assert.equal(await readFile(file, "utf8"), "利用者の内容\n");
        const candidate = path.join(target, result.operations[0].target);
        assert.match(await readFile(candidate, "utf8"), /name: sample/);
        assert.match(result.operations[0].target, /^\.agent-harness\/merge-candidates\//);
      }
    } finally { await rm(root, { recursive: true }); await rm(target, { recursive: true }); }
  }
});
test("保持を選んだ場合は既存の lock 記録を変更しない", async () => {
  const { root, target } = await fixture();
  try {
    const destination = path.join(target, ".agents/skills/workflow-sample/SKILL.md"); await applyPlan(await plan(root, target, "project", ["workflow-sample"]));
    const lockPath = path.join(target, ".agent-harness.lock.json"); const before = await readFile(lockPath, "utf8"); await writeFile(destination, "利用者の内容\n");
    const result = await plan(root, target, "project", ["workflow-sample"], { ".agents/skills/workflow-sample/SKILL.md": "keep" }); assert.equal(result.operations[0].status, "keep");
    await applyPlan(result); assert.equal(await readFile(destination, "utf8"), "利用者の内容\n"); assert.equal(await readFile(lockPath, "utf8"), before);
  } finally { await rm(root, { recursive: true }); await rm(target, { recursive: true }); }
});
test("管理済みファイルの変更と未解決依存関係を検出する", async () => {
  const { root, target } = await fixture();
  try {
    await applyPlan(await plan(root, target, "project", ["workflow-sample"]));
    await writeFile(path.join(target, ".agents/skills/workflow-sample/SKILL.md"), "変更済み\n");
    const modified = await plan(root, target, "project", ["workflow-sample"]); assert.equal(modified.operations[0].status, "conflict");
    await writeFile(path.join(root, "skills", "codex", "workflow-sample", "skill.yaml"), manifest.replace("dependencies: []", "dependencies: [missing-skill]"));
    const unresolved = await plan(root, target, "project", ["workflow-sample"]); assert.match(unresolved.errors[0], /missing-skill/);
  } finally { await rm(root, { recursive: true }); await rm(target, { recursive: true }); }
});
test("subagent の Codex 設定を .codex/agents へ導入する", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "agent-harness-manager-subagent-")); const target = await mkdtemp(path.join(tmpdir(), "agent-target-"));
  try {
    const dir = path.join(root, "subagents", "task-sample"); await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "subagent.yaml"), `id: task-sample\nkind: subagent\nversion: 1.0.0\ndescription: テスト用 subagent。\nprovenance: { sourceId: local, sourceRef: test, license: UNLICENSED }\ncompatibility: { codex: \">=1.0.0\" }\ndependencies: []\ncapabilities: []\ninstall: { scopes: [user, project] }\nrole: role.md\ncodexConfig: codex-agent.toml\n`);
    await writeFile(path.join(dir, "role.md"), "# task-sample\n");
    await writeFile(path.join(dir, "codex-agent.toml"), 'name = "task-sample"\n');
    const result = await plan(root, target, "project", ["task-sample"]);
    assert.ok(result.operations.some((operation) => operation.target === ".codex/agents/task-sample.toml"));
    await applyPlan(result);
    assert.equal(await readFile(path.join(target, ".codex", "agents", "task-sample.toml"), "utf8"), 'name = "task-sample"\n');
  } finally { await rm(root, { recursive: true }); await rm(target, { recursive: true }); }
});
