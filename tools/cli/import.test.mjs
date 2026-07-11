import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";

const importer = path.resolve(import.meta.dirname, "import.mjs");
const importValidator = path.resolve(import.meta.dirname, "import-validate.mjs");
async function setup() {
  const root = await mkdtemp(path.join(tmpdir(), "agent-harness-manager-catalog-"));
  const source = await mkdtemp(path.join(tmpdir(), "agent-harness-manager-source-"));
  await mkdir(path.join(root, "catalog"), { recursive: true });
  await writeFile(path.join(root, "catalog", "sources.yaml"), "version: 1\nsources: []\n");
  await writeFile(path.join(root, "catalog", "naming.yaml"), "prefixes:\n  skill: [workflow-]\n");
  await writeFile(path.join(source, "SKILL.md"), "---\nname: test\ndescription: test\n---\n");
  await writeFile(path.join(source, ".env"), "SECRET=value\n");
  return { root, source };
}
test("禁止ファイルを除外し、ソースを未レビューとして登録する", async () => {
  const { root, source } = await setup();
  try {
    const result = spawnSync(process.execPath, [importer, "--source", "fixture", "--from", source, "--ref", "abc123", "--license", "MIT", "--apply"], { env: { ...process.env, AGENT_HARNESS_MANAGER_ROOT: root }, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    await assert.doesNotReject(() => readFile(path.join(root, "imports", "fixture", "raw", "SKILL.md")));
    await assert.rejects(() => readFile(path.join(root, "imports", "fixture", "raw", ".env")));
    const sources = await readFile(path.join(root, "catalog", "sources.yaml"), "utf8"); assert.match(sources, /repository: local:fixture/); assert.doesNotMatch(sources, new RegExp(source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))); assert.match(sources, /trust: unreviewed/);
    assert.match(await readFile(path.join(root, "imports", "fixture", "review.yaml"), "utf8"), /promotion:/);
    const validation = spawnSync(process.execPath, [importValidator, "--source", "fixture"], { env: { ...process.env, AGENT_HARNESS_MANAGER_ROOT: root }, encoding: "utf8" });
    assert.equal(validation.status, 1, validation.stderr);
  } finally { await rm(root, { recursive: true }); await rm(source, { recursive: true }); }
});
test("絶対パスの repository 記録を拒否する", async () => {
  const { root, source } = await setup();
  try {
    const result = spawnSync(process.execPath, [importer, "--source", "fixture", "--from", source, "--ref", "abc123", "--license", "MIT", "--repository", source], { env: { ...process.env, AGENT_HARNESS_MANAGER_ROOT: root }, encoding: "utf8" });
    assert.equal(result.status, 2); assert.match(result.stderr, /絶対パスではない/);
  } finally { await rm(root, { recursive: true }); await rm(source, { recursive: true }); }
});
