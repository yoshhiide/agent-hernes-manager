import path from "node:path";
import process from "node:process";
import { applyPlan, loadCatalog, plan } from "../core/harness.mjs";

const [command, ...argv] = process.argv.slice(2); const args = Object.fromEntries(argv.filter((_, index) => index % 2 === 0).map((key, index) => [key, argv[index * 2 + 1] ?? true]));
const root = path.resolve(process.env.AGENT_HARNESS_MANAGER_ROOT ?? path.resolve(import.meta.dirname, "../.."));
if (command === "list") { console.log(JSON.stringify([...await loadCatalog(root).then((catalog) => catalog.values())].map(({ id, kind, version, description }) => ({ id, kind, version, description })), null, 2)); }
else if (["plan", "apply", "status", "sync"].includes(command)) {
  if (!args["--target"] || !args["--scope"] || !args["--select"]) throw new Error("--target、--scope、--select を指定してください。");
  const result = await plan(root, path.resolve(args["--target"]), args["--scope"], args["--select"].split(",").filter(Boolean));
  if (command === "apply" || command === "sync") { const records = await applyPlan(result); console.log(JSON.stringify({ applied: records }, null, 2)); }
  else console.log(JSON.stringify(result, null, 2));
} else throw new Error("使用法: harness <list|plan|apply|status|sync> [--target <dir> --scope <user|project> --select <id,...>]");
