import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import process from "node:process";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { applyPlan, loadCatalog, plan } from "../core/harness.mjs";

const root = path.resolve(process.env.AGENT_HARNESS_MANAGER_ROOT ?? path.resolve(import.meta.dirname, "../.."));
const publicDir = path.join(import.meta.dirname, "public");
const port = Number(process.env.PORT ?? 4177);
const buildId = process.env.HARNESS_GUI_BUILD_ID ?? "direct";
const execFileAsync = promisify(execFile);
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };
const resolutionActions = new Set(["keep", "replace", "merge"]);
function response(res, status, body, type = "application/json; charset=utf-8") { res.writeHead(status, { "content-type": type, "cache-control": "no-store" }); res.end(Buffer.isBuffer(body) || typeof body === "string" ? body : JSON.stringify(body)); }
async function body(req) { const chunks = []; for await (const chunk of req) chunks.push(chunk); return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); }
function resolutions(value) {
  if (value == null) return {};
  if (typeof value !== "object" || Array.isArray(value)) throw new Error("競合の解決方針を正しく指定してください。");
  for (const [target, action] of Object.entries(value)) if (!target || typeof action !== "string" || !resolutionActions.has(action)) throw new Error("競合の解決方針を正しく指定してください。");
  return value;
}
async function api(req, res, url) {
  if (req.method === "GET" && url.pathname === "/api/health") return response(res, 200, { buildId });
  if (req.method === "GET" && url.pathname === "/api/catalog") { const catalog = await loadCatalog(root); return response(res, 200, [...catalog.values()].map(({ id, kind, version, description, provenance, compatibility, dependencies, capabilities, install, components, agentsMdRecommendations }) => ({ id, kind, version, description, provenance, compatibility, dependencies, capabilities, install, components, agentsMdRecommendations }))); }
  if (req.method === "POST" && url.pathname === "/api/select-directory") {
    if (process.platform !== "darwin") return response(res, 501, { error: "フォルダ選択ダイアログは現在 macOS のみに対応しています。" });
    try { const { stdout } = await execFileAsync("osascript", ["-e", "POSIX path of (choose folder with prompt \"導入先フォルダを選択してください\")"]); return response(res, 200, { path: stdout.trim().replace(/\/$/, "") }); }
    catch (error) { if (`${error.stderr ?? ""}${error.message}`.includes("-128")) return response(res, 200, { cancelled: true }); throw error; }
  }
  if (req.method === "POST" && ["/api/plan", "/api/apply"].includes(url.pathname)) {
    const request = await body(req); if (!Array.isArray(request.selected) || !request.target || !["user", "project"].includes(request.scope)) return response(res, 400, { error: "selected、target、scope を正しく指定してください。" });
    let selectedResolutions;
    try { selectedResolutions = resolutions(request.resolutions); }
    catch (error) { return response(res, 400, { error: error.message }); }
    const result = await plan(root, path.resolve(request.target), request.scope, request.selected, selectedResolutions);
    if (url.pathname === "/api/plan") return response(res, 200, result);
    try { return response(res, 200, { plan: result, applied: await applyPlan(result) }); } catch (error) { return response(res, 409, { plan: result, error: error.message }); }
  }
  return response(res, 404, { error: "API が見つかりません。" });
}
export function createServer() {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host}`);
      if (url.pathname.startsWith("/api/")) return await api(req, res, url);
      const relative = url.pathname === "/" ? "index.html" : url.pathname.slice(1); const file = path.resolve(publicDir, relative);
      if (!file.startsWith(`${publicDir}${path.sep}`)) return response(res, 403, "Forbidden", "text/plain");
      return response(res, 200, await fs.readFile(file), types[path.extname(file)] ?? "application/octet-stream");
    } catch (error) { return response(res, error.code === "ENOENT" ? 404 : 500, { error: error.message }); }
  });
}
if (process.argv[1] === new URL(import.meta.url).pathname) createServer().listen(port, "127.0.0.1", () => console.log(`Agent Harness Manager: http://127.0.0.1:${port}`));
