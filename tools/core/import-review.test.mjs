import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { reviewImport } from "./import-review.mjs";

const naming = { prefixes: { skill: ["workflow-"], subagent: ["task-"] } };
const manifest = `id: workflow-example
kind: skill
version: 1.0.0
description: 可搬性の検証用 skill。
provenance: { sourceId: local, sourceRef: abc, license: MIT }
compatibility: { codex: ">=1.0.0" }
dependencies: []
capabilities: []
install: { scopes: [user, project] }
entrypoint: SKILL.md
`;
async function fixture({ name = "workflow-example", skill = "相対パスだけを使います。", manifestSource = manifest } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), "agent-import-review-")); const dir = path.join(root, name);
  await mkdir(dir, { recursive: true }); await writeFile(path.join(dir, "SKILL.md"), skill); await writeFile(path.join(dir, "skill.yaml"), manifestSource);
  return { root, files: [{ absolute: path.join(dir, "SKILL.md"), relative: `${name}/SKILL.md`, forbidden: false }, { absolute: path.join(dir, "skill.yaml"), relative: `${name}/skill.yaml`, forbidden: false }] };
}
test("可搬性を満たす取り込み候補を昇格候補にする", async () => {
  const source = await fixture(); try { const review = await reviewImport({ root: source.root, files: source.files, naming }); assert.equal(review.status, "ready"); assert.equal(review.summary.blockers, 0); } finally { await rm(source.root, { recursive: true }); }
});
test("絶対パス、scope不足、命名違反を blocker にする", async () => {
  const source = await fixture({ name: "legacy-example", skill: "設定は /Users/example/.codex を使います。", manifestSource: manifest.replace("scopes: [user, project]", "scopes: [project]") });
  try { const review = await reviewImport({ root: source.root, files: source.files, naming }); assert.equal(review.status, "blocked"); assert.deepEqual(new Set(review.issues.map((issue) => issue.rule)), new Set(["naming-prefix", "portable-scope", "absolute-path"])); } finally { await rm(source.root, { recursive: true }); }
});
