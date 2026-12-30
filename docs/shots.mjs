// Takes the pictures in docs/images from a demo Bobot with invented data: node docs/shots.mjs
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const click = (text) => `[...document.querySelectorAll("button,[role=button],a")].find((b) => b.textContent.includes(${JSON.stringify(text)}))?.click()`;
const open = `document.querySelectorAll("details").forEach((d) => { d.open = true; })`;
const PAGES = [["overview", "/overview"], ["jira", "/jira"], ["issue", "/jira/APP-214"], ["issue-live", "/jira/APP-203/history"], ["issue-code", "/jira/APP-203/code", open], ["jira-charts", "/jira/charts"], ["news", "/overview/news"], ["talk", "/jira/APP-208"], ["post-all", "/jira/replies", click("Post all")], ["rules", "/rules"], ["activity", "/activity"], ["settings", "/settings"], ["replies", "/replies", click("Daniel Lim")], ["jira-replies", "/jira/replies"], ["agents", "/agents", click("7 days")], ["agent", "/agents/43", click("Listen")],
  ["insights", "/insights"], ["knowledge", "/knowledge"], ["people", "/people"], ["style", "/style"]];
const TALL = { overview: 1250, talk: 1500, agent: 1250, jira: 1000, "issue-live": 1700, "issue-code": 1000, "jira-charts": 1750, issue: 1250, news: 1300, settings: 1600, insights: 1700 }; // the first picture shows the whole page

function browser() { // a headless browser of its own when there is one, so the person's Chrome is left alone
  const ls = (d) => { try { return readdirSync(d).sort().reverse().map((n) => join(d, n)); } catch { return []; } };
  for (const d of ls(join(homedir(), ".cache/puppeteer/chrome-headless-shell"))) for (const s of ls(d)) if (existsSync(join(s, "chrome-headless-shell"))) return join(s, "chrome-headless-shell");
  return process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
}
const profile = mkdtempSync(join(tmpdir(), "bobot-shots-"));
const demo = spawn("uv", ["run", "--no-sync", "python", join(here, "demo.py"), "7790"], { cwd: join(here, ".."), stdio: ["ignore", "pipe", "inherit"], detached: true });
const chrome = spawn(browser(), ["--headless=new", "--hide-scrollbars", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const quit = async (code) => { try { process.kill(-demo.pid); } catch {} chrome.kill(); await sleep(800); rmSync(profile, { recursive: true, force: true, maxRetries: 9 }); process.exit(code); };
setTimeout(() => { console.error("Too slow"); void quit(1); }, 110000).unref();
try {
  const url = await new Promise((r, no) => { let s = ""; demo.stdout.on("data", (d) => { s += d; const m = /http\S+#key=\S+/.exec(s); if (m) r(m[0]); }); demo.once("exit", () => no(new Error("The demo did not start"))); });
  let tab;
  for (let n = 0; n < 60 && !tab; n++) { await sleep(250); try { const port = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]; tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page"); } catch {} }
  for (let n = 0; n < 60; n++) { try { await fetch(url); break; } catch { await sleep(250); } }
  const ws = new WebSocket(tab.webSocketDebuggerUrl), wait = new Map();
  await new Promise((r) => { ws.onopen = r; });
  let id = 0;
  ws.onmessage = (m) => { const d = JSON.parse(m.data); wait.get(d.id)?.(d.result ?? d.error); if (d.method === "Runtime.exceptionThrown") console.error("In the page:", d.params.exceptionDetails.exception?.description); };
  const send = (method, params = {}) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  await send("Runtime.enable"); await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 860, deviceScaleFactor: 2, mobile: false });
  await send("Page.navigate", { url }); await sleep(2000);
  for (const [name, path, ...steps] of PAGES) {
    await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: TALL[name] ?? 860, deviceScaleFactor: 2, mobile: false });
    await send("Runtime.evaluate", { expression: `location.hash = "#${path}"; scrollTo(0, 0)` }); await sleep(1500);
    for (const s of steps) { await send("Runtime.evaluate", { expression: s }); await sleep(900); }
    writeFileSync(join(here, "images", `${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  }
  await quit(0);
} catch (e) { console.error(e); await quit(1); }
