import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const root = path.resolve(process.env.AGENT_HARNESS_MANAGER_ROOT ?? path.resolve(import.meta.dirname, "../.."));
const errors = [];
const exists = async (file) => { try { await fs.access(file); return true; } catch { return false; } };
for (const entry of await fs.readdir(path.join(root, "plugins"), { withFileTypes: true })) if (entry.isDirectory()) {
  const dir = path.join(root, "plugins", entry.name); const file = path.join(dir, ".codex-plugin", "plugin.json");
  if (!await exists(file)) { errors.push(`plugins/${entry.name}: .codex-plugin/plugin.json がありません。`); continue; }
  let plugin; try { plugin = JSON.parse(await fs.readFile(file, "utf8")); } catch (error) { errors.push(`plugins/${entry.name}: plugin.json を解析できません: ${error.message}`); continue; }
  if (plugin.name !== entry.name) errors.push(`plugins/${entry.name}: plugin.json の name がディレクトリ名と一致しません。`);
  if (!plugin.version || !plugin.description) errors.push(`plugins/${entry.name}: version と description が必要です。`);
  for (const field of ["skills", "mcpServers", "apps"]) if (plugin[field]) { const target = path.resolve(dir, plugin[field]); if (!target.startsWith(`${dir}${path.sep}`) || !await exists(target)) errors.push(`plugins/${entry.name}: ${field} の参照先が存在しません。`); }
  if (plugin.hooks) errors.push(`plugins/${entry.name}: hooks はこの plugin では未対応です。`);
}
const marketFile = path.join(root, ".agents", "plugins", "marketplace.json");
if (!await exists(marketFile)) errors.push(".agents/plugins/marketplace.json がありません。");
else { const market = JSON.parse(await fs.readFile(marketFile, "utf8")); for (const entry of market.plugins ?? []) { for (const key of ["installation", "authentication"]) if (!entry.policy?.[key]) errors.push(`marketplace の ${entry.name}: policy.${key} がありません。`); if (!entry.category) errors.push(`marketplace の ${entry.name}: category がありません。`); if (!entry.source?.path?.startsWith("./plugins/")) errors.push(`marketplace の ${entry.name}: source.path は ./plugins/ で始めてください。`); if (!await exists(path.join(root, "plugins", entry.name))) errors.push(`marketplace の ${entry.name}: 対応する plugin がありません。`); } }
if (errors.length) { console.error(`plugin 検証失敗: ${errors.length} 件\n${errors.map((error) => `- ${error}`).join("\n")}`); process.exitCode = 1; } else console.log("plugin 検証成功。");
