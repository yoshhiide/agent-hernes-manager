import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import YAML from "yaml";

const root = path.resolve(process.env.AGENT_HARNESS_MANAGER_ROOT ?? path.resolve(import.meta.dirname, "../.."));
const kinds = new Map([
  ["guidance", ["guidance", "guidance.yaml"]], ["skill", ["skills", "skill.yaml"]],
  ["mcp", ["mcps", "mcp.yaml"]], ["subagent", ["subagents", "subagent.yaml"]],
  ["plugin", ["plugins", "harness.yaml"]], ["kit", ["kits", "kit.yaml"]]
]);
const idPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const semverPattern = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
const recommendationKinds = new Set(["skill", "subagent", "mcp", "plugin"]);
const naming = YAML.parse(await fs.readFile(path.join(root, "catalog", "naming.yaml"), "utf8"));
const profileFile = path.join(root, "catalog", "model-profiles.yaml");
const modelProfiles = YAML.parse(await fs.readFile(profileFile, "utf8").catch((cause) => cause.code === "ENOENT" ? "profiles: {}\n" : Promise.reject(cause)));
const errors = [];
const items = [];

async function directories(dir) {
  try { return (await fs.readdir(dir, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name); }
  catch (error) { if (error.code === "ENOENT") return []; throw error; }
}
async function manifestFiles(dir, filename) {
  const found = [];
  try {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const entryPath = path.join(dir, entry.name);
      if (entry.isFile() && entry.name === filename) found.push(entryPath);
      if (entry.isDirectory()) found.push(...await manifestFiles(entryPath, filename));
    }
  } catch (cause) { if (cause.code !== "ENOENT") throw cause; }
  return found;
}
function error(file, message) { errors.push(`${path.relative(root, file)}: ${message}`); }
function relative(value) { return typeof value === "string" && value.length > 0 && !value.startsWith("/") && !value.startsWith("~") && !/^[A-Za-z]:[\\/]/.test(value) && !value.includes("..") ; }
function hasAbsolutePath(value) { return typeof value === "string" && /(?:^|[\s`"'(])(?:~\/|\/[^\s`"')\]]+|[A-Za-z]:[\\/])/.test(value); }
function validateAgentsMdRecommendations(file, data) {
  const recommendations = data.agentsMdRecommendations;
  if (recommendations == null) return;
  if (!Array.isArray(recommendations)) { error(file, "agentsMdRecommendations は配列で指定してください。"); return; }
  const ids = new Set();
  for (const [index, recommendation] of recommendations.entries()) {
    const label = `agentsMdRecommendations[${index}]`;
    if (!idPattern.test(recommendation?.id ?? "")) error(file, `${label}.id は kebab-case で指定してください。`);
    else if (ids.has(recommendation.id)) error(file, `${label}.id が重複しています。`); else ids.add(recommendation.id);
    for (const key of ["title", "useWhen", "content"]) if (!recommendation?.[key]?.trim()) error(file, `${label}.${key} を指定してください。`);
    if (hasAbsolutePath(recommendation?.useWhen) || hasAbsolutePath(recommendation?.content)) error(file, `${label} に絶対パスを含めることはできません。`);
    if (!Array.isArray(recommendation?.entrypoints) || recommendation.entrypoints.length === 0) { error(file, `${label}.entrypoints は一つ以上指定してください。`); continue; }
    for (const [entryIndex, entrypoint] of recommendation.entrypoints.entries()) {
      const entryLabel = `${label}.entrypoints[${entryIndex}]`;
      if (!recommendationKinds.has(entrypoint?.kind)) error(file, `${entryLabel}.kind は skill、subagent、mcp、plugin のいずれかで指定してください。`);
      if (!idPattern.test(entrypoint?.id ?? "")) error(file, `${entryLabel}.id は kebab-case で指定してください。`);
      if (entrypoint?.label != null && !entrypoint.label.trim()) error(file, `${entryLabel}.label は空にできません。`);
      if (hasAbsolutePath(entrypoint?.label)) error(file, `${entryLabel}.label に絶対パスを含めることはできません。`);
    }
  }
}
function validateCommon(file, data, kind, directoryId) {
  for (const key of ["id", "kind", "version", "description", "provenance", "compatibility", "dependencies", "capabilities", "install"]) if (!(key in data)) error(file, `必須項目 ${key} がありません。`);
  if (data.kind !== kind) error(file, `kind は ${kind} である必要があります。`);
  if (!idPattern.test(data.id ?? "")) error(file, "id は kebab-case で指定してください。");
  if (!(naming.prefixes?.[kind] ?? []).some((prefix) => data.id?.startsWith(prefix))) error(file, `id は ${kind} の許可プレフィックス (${(naming.prefixes?.[kind] ?? []).join(", ")}) で始めてください。`);
  if (data.id !== directoryId) error(file, "id とディレクトリ名が一致していません。");
  if (!semverPattern.test(data.version ?? "")) error(file, "version は SemVer 形式で指定してください。");
  if (!data.description?.trim()) error(file, "description を指定してください。");
  for (const key of ["sourceId", "sourceRef", "license"]) if (!data.provenance?.[key]) error(file, `provenance.${key} を指定してください。`);
  if (!data.compatibility?.codex) error(file, "compatibility.codex を指定してください。");
  if (!Array.isArray(data.dependencies) || !Array.isArray(data.capabilities) || !Array.isArray(data.install?.scopes)) error(file, "dependencies、capabilities、install.scopes は配列で指定してください。");
  if (data.install?.scopes?.some((scope) => !["user", "project"].includes(scope))) error(file, "install.scopes は user または project のみ指定できます。");
  if (data.install?.rename && Object.entries(data.install.rename).some(([from, to]) => !relative(from) || !relative(to))) error(file, "install.rename は親ディレクトリを参照しない相対パスで指定してください。");
  if (kind === "guidance" && (!data.entrypoint || !data.install?.rename?.[data.entrypoint])) error(file, "guidance には entrypoint と、その entrypoint の install.rename が必要です。");
  if (kind === "skill" && data.entrypoint !== "SKILL.md") error(file, "skill の entrypoint は SKILL.md である必要があります。");
  if (kind === "subagent" && data.role !== "role.md") error(file, "subagent の role は role.md である必要があります。");
  if (kind === "subagent" && data.codexConfig !== "codex-agent.toml") error(file, "subagent の codexConfig は codex-agent.toml である必要があります。");
  if (kind === "plugin" && data.pluginManifest !== ".codex-plugin/plugin.json") error(file, "pluginManifest は .codex-plugin/plugin.json である必要があります。");
  if (kind === "kit" && (!Array.isArray(data.components) || data.components.length === 0)) error(file, "kit には一つ以上の components が必要です。");
  validateAgentsMdRecommendations(file, data);
}
async function validateSubagentExecution(file, data) {
  const execution = data.execution;
  if (!execution?.profile || !execution?.purpose || !execution?.model || !execution?.reasoningEffort) { error(file, "subagent には execution.profile、purpose、model、reasoningEffort が必要です。"); return; }
  const profile = modelProfiles.profiles?.[execution.profile];
  if (!profile) { error(file, `execution.profile ${execution.profile} が catalog/model-profiles.yaml にありません。`); return; }
  if (profile.model !== execution.model || profile.reasoningEffort !== execution.reasoningEffort) error(file, "execution の model と reasoningEffort は指定 profile と一致する必要があります。");
  if (!profile.allowedUses?.includes(execution.purpose)) error(file, `execution.purpose ${execution.purpose} は profile ${execution.profile} の許可用途ではありません。`);
  const config = path.join(path.dirname(file), data.codexConfig ?? "");
  try {
    const text = await fs.readFile(config, "utf8");
    const model = text.match(/^model = "([^"]+)"$/m)?.[1];
    const effort = text.match(/^model_reasoning_effort = "([^"]+)"$/m)?.[1];
    if (model !== execution.model || effort !== execution.reasoningEffort) error(file, "codex-agent.toml のモデル／Effort は execution と一致する必要があります。");
  } catch (cause) { error(file, `codex-agent.toml を読み込めません: ${cause.message}`); }
}

for (const [kind, [base, filename]] of kinds) {
  for (const file of await manifestFiles(path.join(root, base), filename)) {
    if (kind === "guidance") continue;
    const id = path.basename(path.dirname(file));
    try { const data = YAML.parse(await fs.readFile(file, "utf8")); validateCommon(file, data ?? {}, kind, id); if (kind === "subagent") await validateSubagentExecution(file, data ?? {}); items.push({ id, kind, data, file }); }
    catch (cause) { error(file, `読み込みまたは構文解析に失敗しました: ${cause.message}`); }
  }
}
for (const scope of ["user", "project", "scoped"]) for (const id of await directories(path.join(root, "guidance", scope))) {
  const file = path.join(root, "guidance", scope, id, "guidance.yaml");
  try { const data = YAML.parse(await fs.readFile(file, "utf8")); validateCommon(file, data ?? {}, "guidance", id); items.push({ id, kind: "guidance", data, file }); }
  catch (cause) { error(file, `読み込みまたは構文解析に失敗しました: ${cause.message}`); }
}
const ids = new Set();
for (const item of items) { if (ids.has(item.id)) error(item.file, `id ${item.id} が重複しています。`); ids.add(item.id); }
const itemsById = new Map(items.map((item) => [item.id, item]));
function reaches(sourceId, targetId, visited = new Set()) {
  if (sourceId === targetId) return true;
  if (visited.has(sourceId)) return false;
  visited.add(sourceId);
  const source = itemsById.get(sourceId);
  return (source?.data.dependencies ?? []).some((dependency) => dependency === targetId || reaches(dependency, targetId, visited));
}
for (const item of items) for (const dependency of item.data.dependencies ?? []) if (!ids.has(dependency)) error(item.file, `依存先 ${dependency} が見つかりません。`);
for (const item of items) for (const [index, recommendation] of (item.data.agentsMdRecommendations ?? []).entries()) for (const entrypoint of recommendation.entrypoints ?? []) {
  const target = itemsById.get(entrypoint.id);
  if (!target) error(item.file, `agentsMdRecommendations[${index}] の入口 ${entrypoint.id} が見つかりません。`);
  else if (target.kind !== entrypoint.kind) error(item.file, `agentsMdRecommendations[${index}] の入口 ${entrypoint.id} の kind が一致しません。`);
  else if (!reaches(item.id, entrypoint.id)) error(item.file, `agentsMdRecommendations[${index}] の入口 ${entrypoint.id} はコンポーネント自身または依存グラフ内である必要があります。`);
}
const pluginDependencies = new Set(items.filter((item) => item.kind === "plugin").flatMap((item) => item.data.dependencies ?? []));
for (const item of items) if (["guidance", "skill", "mcp", "subagent"].includes(item.kind) && item.data.provenance?.sourceId !== "local" && !pluginDependencies.has(item.id)) error(item.file, "外部取り込みコンポーネントは plugin の直接依存に含める必要があります。");
if (errors.length) { console.error(`検証失敗: ${errors.length} 件`); console.error(errors.map((message) => `- ${message}`).join("\n")); process.exitCode = 1; }
else console.log(`検証成功: ${items.length} 個のコンポーネントを確認しました。`);
