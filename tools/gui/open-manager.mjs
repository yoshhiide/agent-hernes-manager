import crypto from "node:crypto";
import { execFile, spawn } from "node:child_process";
import fs from "node:fs/promises";
import { promisify } from "node:util";

const host = "127.0.0.1";
const port = Number(process.env.HARNESS_GUI_PORT ?? 4177);
const url = `http://${host}:${port}/`;
const startupTimeoutMs = 15_000;
const openOnStart = !process.argv.includes("--no-open");
const execFileAsync = promisify(execFile);
const buildId = await sourceFingerprint(process.cwd());

if (await isReady(url)) {
  const runningBuildId = await runningBuild(url);
  if (runningBuildId === buildId) {
    console.log(`Agent Harness Manager は既に起動しています: ${url}`);
    if (openOnStart) await openBrowser(url);
    else console.log("ブラウザは自動で開きません。");
    process.exit(0);
  }
  console.log("古い Agent Harness Manager を検出しました。現在のソースで再起動します。");
  await stopExistingServer(port);
  await waitForStopped(url, startupTimeoutMs);
}

const server = spawn(process.execPath, ["tools/gui/server.mjs"], {
  cwd: process.cwd(),
  env: { ...process.env, PORT: String(port), HARNESS_GUI_BUILD_ID: buildId },
  stdio: "inherit"
});
let stopping = false;
function stop(exitCode) {
  if (!stopping) { stopping = true; if (!server.killed) server.kill("SIGTERM"); }
  process.exit(exitCode);
}
process.on("SIGINT", () => stop(130));
process.on("SIGTERM", () => stop(143));
try {
  await waitForServer(url, startupTimeoutMs);
  if (openOnStart) {
    await openBrowser(url);
    console.log(`Agent Harness Manager をブラウザで開きました: ${url}`);
  } else console.log(`Agent Harness Manager を起動しました（ブラウザは自動で開きません）: ${url}`);
} catch (error) {
  if (!server.killed) server.kill("SIGTERM");
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
await new Promise((resolve) => server.on("exit", resolve));

async function waitForServer(target, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) { if (await isReady(target)) return; await new Promise((resolve) => setTimeout(resolve, 200)); }
  throw new Error(`Agent Harness Manager の起動待ちがタイムアウトしました: ${target}`);
}
async function isReady(target) { try { return (await fetch(target, { cache: "no-store" })).ok; } catch { return false; } }
async function runningBuild(target) {
  try { const response = await fetch(new URL("/api/health", target), { cache: "no-store" }); if (!response.ok) return undefined; return (await response.json()).buildId; }
  catch { return undefined; }
}
async function sourceFingerprint(root) {
  const digest = crypto.createHash("sha256");
  for (const relative of ["tools/gui/open-manager.mjs", "tools/gui/server.mjs", "tools/gui/public/index.html", "tools/gui/public/app.js", "tools/gui/public/styles.css", "tools/core/harness.mjs"]) {
    digest.update(relative); digest.update(await fs.readFile(new URL(relative, `file://${root}/`)));
  }
  return digest.digest("hex").slice(0, 16);
}
async function stopExistingServer(currentPort) {
  let stdout;
  try { ({ stdout } = await execFileAsync("lsof", ["-tiTCP:" + currentPort, "-sTCP:LISTEN"])); }
  catch (error) { if (error.code === 1) throw new Error(`起動中の Agent Harness Manager (${currentPort}) の停止対象を特定できません。`); throw error; }
  const pids = stdout.split(/\s+/).filter(Boolean).map(Number).filter((pid) => Number.isInteger(pid) && pid !== process.pid);
  if (!pids.length) throw new Error(`起動中の Agent Harness Manager (${currentPort}) の停止対象を特定できません。`);
  for (const pid of pids) process.kill(pid, "SIGTERM");
}
async function waitForStopped(target, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) { if (!await isReady(target)) return; await new Promise((resolve) => setTimeout(resolve, 100)); }
  throw new Error("古い Agent Harness Manager を停止できませんでした。起動元のプロセスを終了してから再実行してください。");
}
async function openBrowser(target) {
  const command = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", target] : [target];
  const opener = spawn(command, args, { detached: true, stdio: "ignore", shell: false }); opener.unref();
}
