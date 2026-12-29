#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import net from "node:net";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const SKILL_DIR = dirname(SCRIPT_PATH);
const REPO_ROOT = resolve(SKILL_DIR, "../../..");
const RUNS_ROOT = process.env.VERIFY_LURK_JP_HOME || "/tmp/verify-lurk-jp";
const POINTER_PATH = join(RUNS_ROOT, "current-run");
const BUDGET_BYTES = 102400;
const FEATURES = [
  "home",
  "blog-and-rss",
  "tools",
  "about-and-colophon",
  "error-pages-and-headers",
];
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
};

const HELP = `verify-lurk-jp — drive the lurk.jp Hugo site over HTTP and capture proof.

Usage:
  node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs <command> [flags]

Commands:
  build      Run hugo --minify into this run's isolated public dir
  launch     Build if needed, start an isolated local server, wait until ready
  serve      Alias of launch
  doctor     Read-only health check of Hugo, the build, and the owned server
  check      Drive one mapped feature or every feature (--feature NAME|all)
  inspect    Fetch one path and summarize status, title, headings, scripts
  routes     List built routes and fetch each one
  links      Crawl internal hrefs from the mapped pages
  headers    Show response headers for a path (default /)
  weight     Measure homepage weight after scene filtering against 100 KiB
  screenshots Capture desktop and mobile PNGs in one Playwright browser pass
  cleanup    Stop only the PID this run started; keep proof artifacts
  help       Show this text

Flags:
  --json              Machine-readable JSON on stdout (default)
  --pretty            Pretty-print JSON
  --run-id ID         Isolate state under ${RUNS_ROOT}/ID
  --port N            Bind this port on launch (default: ephemeral free port)
  --path PATH         Path for inspect or headers (example: /blog/)
  --feature NAME      Feature for check: ${FEATURES.join(", ")}, or all
  --screenshots       Force the Playwright screenshot pass during check
  --no-screenshots    Skip screenshots during check --feature all
  --dry-run           For build, launch, serve, cleanup: report the plan only
  --help              Show this text

State and proof:
  Run directory:      ${RUNS_ROOT}/<run-id>/
  State file:         ${RUNS_ROOT}/<run-id>/state.json
  Server log:         ${RUNS_ROOT}/<run-id>/server.log
  Isolated build:     ${RUNS_ROOT}/<run-id>/public/
  Proof artifacts:    ${RUNS_ROOT}/<run-id>/evidence/
  Current run pointer:${POINTER_PATH}

The local server serves the Hugo output, applies static/_headers, returns
404.html with status 404, and invokes functions/index.js onRequest for / and
/index.html, including streamed bodies. Node fetch is not a terminal client, so
those homepage checks stay HTML. Redirects in production come from the runtime
secret REDIRECTS_JSON. This tool never reads, prints, or writes redirect
mappings. If REDIRECTS_JSON is set, doctor reports only that it is set.

Examples:
  node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs launch --run-id demo
  node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs doctor --run-id demo
  node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs check --feature home --run-id demo
  node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs check --feature all --run-id demo
  node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs screenshots --run-id demo
  node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs cleanup --run-id demo
`;

function parseArgs(argv) {
  const flags = {
    json: true,
    pretty: false,
    dryRun: false,
    help: false,
    runId: process.env.VERIFY_LURK_JP_RUN_ID || "",
    port: process.env.VERIFY_LURK_JP_PORT
      ? Number(process.env.VERIFY_LURK_JP_PORT)
      : 0,
    path: "",
    feature: "",
    screenshots: null,
  };
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") flags.help = true;
    else if (arg === "--json") flags.json = true;
    else if (arg === "--pretty") flags.pretty = true;
    else if (arg === "--dry-run") flags.dryRun = true;
    else if (arg === "--run-id") flags.runId = argv[++i] || "";
    else if (arg.startsWith("--run-id=")) flags.runId = arg.slice(9);
    else if (arg === "--port") flags.port = Number(argv[++i] || 0);
    else if (arg.startsWith("--port=")) flags.port = Number(arg.slice(7));
    else if (arg === "--path") flags.path = argv[++i] || "";
    else if (arg.startsWith("--path=")) flags.path = arg.slice(7);
    else if (arg === "--feature") flags.feature = argv[++i] || "";
    else if (arg.startsWith("--feature=")) flags.feature = arg.slice(10);
    else if (arg === "--screenshots") flags.screenshots = true;
    else if (arg === "--no-screenshots") flags.screenshots = false;
    else if (arg.startsWith("-")) {
      fail(`Unknown flag ${arg}. Run with --help for the command list.`);
    } else rest.push(arg);
  }
  return { flags, rest };
}

function emit(payload, flags, exitCode = 0) {
  const text = flags.pretty
    ? `${JSON.stringify(payload, null, 2)}\n`
    : `${JSON.stringify(payload)}\n`;
  process.stdout.write(text);
  process.exit(exitCode);
}

function fail(message, extra = {}, exitCode = 1) {
  const payload = { ok: false, error: message, ...extra };
  process.stdout.write(`${JSON.stringify(payload)}\n`);
  process.exit(exitCode);
}

function nowIso() {
  return new Date().toISOString();
}

function makeRunId() {
  const rand = Math.random().toString(36).slice(2, 8);
  return `run-${Date.now()}-${process.pid}-${rand}`;
}

function runDir(runId) {
  return join(RUNS_ROOT, runId);
}

function pathsFor(runId) {
  const root = runDir(runId);
  return {
    root,
    state: join(root, "state.json"),
    log: join(root, "server.log"),
    publicDir: join(root, "public"),
    evidence: join(root, "evidence"),
  };
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

function pidAlive(pid) {
  if (!pid || !Number.isInteger(pid)) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readPointer() {
  if (!existsSync(POINTER_PATH)) return "";
  return readFileSync(POINTER_PATH, "utf8").trim();
}

function listLiveRuns() {
  if (!existsSync(RUNS_ROOT)) return [];
  return readdirSync(RUNS_ROOT)
    .filter((name) => name !== "current-run")
    .map((name) => {
      const statePath = join(RUNS_ROOT, name, "state.json");
      if (!existsSync(statePath)) return null;
      try {
        const state = readJson(statePath);
        if (state.pid && pidAlive(state.pid)) return state;
      } catch {
        return null;
      }
      return null;
    })
    .filter(Boolean);
}

function resolveRunId(flags, { required = true, allowMissingState = false } = {}) {
  if (flags.runId) return flags.runId;
  const pointer = readPointer();
  if (pointer) return pointer;
  const live = listLiveRuns();
  if (live.length === 1) return live[0].runId;
  if (live.length > 1) {
    fail("Several verify-lurk-jp servers are running. Pass --run-id for the instance you launched.", {
      hint: "Read runId from the launch JSON, then rerun with --run-id <id>.",
      liveRunIds: live.map((item) => item.runId),
    });
  }
  if (!required || allowMissingState) return "";
  fail("No verify-lurk-jp run is active. Launch an isolated server first.", {
    hint: "Run: node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs launch",
  });
}

function loadState(runId) {
  const paths = pathsFor(runId);
  if (!existsSync(paths.state)) {
    fail(`No state file for run ${runId}. Launch this run before driving it.`, {
      hint: `Run: node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs launch --run-id ${runId}`,
      runId,
    });
  }
  return readJson(paths.state);
}

function saveEvidence(runId, name, payload) {
  const paths = pathsFor(runId);
  mkdirSync(paths.evidence, { recursive: true });
  const file = join(paths.evidence, name);
  writeJson(file, payload);
  return file;
}

function hugoVersion() {
  const result = spawnSync("hugo", ["version"], { encoding: "utf8" });
  if (result.error || result.status !== 0) {
    return { ok: false, error: result.error?.message || result.stderr || "hugo failed" };
  }
  return { ok: true, version: (result.stdout || result.stderr || "").trim() };
}

function findFreePort(preferred) {
  return new Promise((resolvePort, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(preferred || 0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolvePort(port));
    });
  });
}

function parseHeadersFile(text) {
  const rules = [];
  let current = null;
  for (const rawLine of text.split(/\r?\n/)) {
    if (!rawLine.trim() || rawLine.trim().startsWith("#")) continue;
    if (!/^\s/.test(rawLine)) {
      current = { pattern: rawLine.trim(), headers: [] };
      rules.push(current);
      continue;
    }
    if (!current) continue;
    const idx = rawLine.indexOf(":");
    if (idx === -1) continue;
    current.headers.push({
      name: rawLine.slice(0, idx).trim(),
      value: rawLine.slice(idx + 1).trim(),
    });
  }
  return rules;
}

function patternMatches(pattern, urlPath) {
  if (pattern === "/*") return true;
  if (pattern.endsWith("*")) return urlPath.startsWith(pattern.slice(0, -1));
  return urlPath === pattern;
}

function applyHeaderRules(rules, urlPath, headers) {
  for (const rule of rules) {
    if (!patternMatches(rule.pattern, urlPath)) continue;
    for (const header of rule.headers) headers[header.name] = header.value;
  }
}

function contentTypeFor(filePath) {
  return MIME[extname(filePath).toLowerCase()] || "application/octet-stream";
}

function safePublicPath(publicDir, urlPath) {
  const decoded = decodeURIComponent(urlPath.split("?")[0]);
  const cleaned = decoded.replace(/\\/g, "/");
  const resolved = resolve(publicDir, `.${cleaned}`);
  const root = resolve(publicDir);
  if (resolved !== root && !resolved.startsWith(root + sep)) return null;
  return resolved;
}

function candidateFiles(publicDir, urlPath) {
  const pathname = urlPath.split("?")[0] || "/";
  const direct = safePublicPath(publicDir, pathname);
  if (!direct) return [];
  const candidates = [];
  if (pathname.endsWith("/")) {
    candidates.push(join(direct, "index.html"));
  } else {
    candidates.push(direct);
    candidates.push(`${direct}.html`);
    candidates.push(join(direct, "index.html"));
  }
  return candidates;
}

async function loadSceneModule() {
  const scenePath = join(REPO_ROOT, "functions/_scene.js");
  return import(pathToFileURL(scenePath).href);
}

async function loadHomepageModule() {
  const homepagePath = join(REPO_ROOT, "functions/index.js");
  return import(pathToFileURL(homepagePath).href);
}

function requestFromNode(req, url, method) {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else {
      headers.set(key, value);
    }
  }
  return new Request(url, { method, headers });
}

async function writeWebResponse(req, res, response, extraHeaders) {
  const out = { ...extraHeaders };
  response.headers.forEach((value, key) => {
    out[key] = value;
  });
  res.writeHead(response.status, out);
  if (req.method === "HEAD" || !response.body) {
    res.end();
    return;
  }
  const reader = response.body.getReader();
  const cancel = () => {
    reader.cancel().catch(() => {});
  };
  req.on("close", cancel);
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      if (!res.write(chunk)) {
        await new Promise((resolve) => res.once("drain", resolve));
      }
    }
  } finally {
    req.off("close", cancel);
    res.end();
  }
}

function isHomepage(urlPath) {
  const pathname = urlPath.split("?")[0];
  return pathname === "/" || pathname === "/index.html";
}

function shouldInvokeFunction(urlPath) {
  const pathname = urlPath.split("?")[0] || "/";
  if (pathname.startsWith("/css/")) return false;
  if (pathname.startsWith("/hotlink-ok/")) return false;
  if (pathname.startsWith("/.well-known/")) return false;
  if (
    pathname === "/favicon.ico" ||
    pathname === "/favicon.svg" ||
    pathname === "/apple-touch-icon.png" ||
    pathname === "/robots.txt" ||
    pathname === "/rss.css"
  ) {
    return false;
  }
  return true;
}

function assetResponse(publicDir, request) {
  const url = new URL(request.url);
  const candidates = candidateFiles(publicDir, url.pathname);
  const found = candidates.find((file) => existsSync(file) && statSync(file).isFile());
  if (found) {
    const body = request.method === "HEAD" ? null : readFileSync(found);
    return new Response(body, {
      status: 200,
      headers: { "Content-Type": contentTypeFor(found) },
    });
  }
  const notFound = join(publicDir, "404.html");
  if (existsSync(notFound)) {
    const body = request.method === "HEAD" ? null : readFileSync(notFound);
    return new Response(body, {
      status: 404,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }
  return new Response("not found", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

async function startWorker(runId, port, publicDir) {
  const paths = pathsFor(runId);
  const headersPath = join(publicDir, "_headers");
  const headerRules = existsSync(headersPath)
    ? parseHeadersFile(readFileSync(headersPath, "utf8"))
    : [];
  const homepage = await loadHomepageModule();

  const server = http.createServer(async (req, res) => {
    try {
      const host = req.headers.host || `127.0.0.1:${port}`;
      const url = new URL(req.url || "/", `http://${host}`);
      const method = req.method || "GET";
      if (method !== "GET" && method !== "HEAD") {
        res.writeHead(405, { Allow: "GET, HEAD" });
        res.end("method not allowed");
        return;
      }

      const headers = {
        "X-Verify-Lurk-Jp-Run": runId,
      };
      applyHeaderRules(headerRules, url.pathname, headers);

      const send = (status, filePath, body, extra = {}) => {
        const out = { ...headers, ...extra };
        if (!out["Content-Type"] && filePath) out["Content-Type"] = contentTypeFor(filePath);
        res.writeHead(status, out);
        if (method === "HEAD") res.end();
        else res.end(body);
      };

      if (shouldInvokeFunction(url.pathname)) {
        const request = requestFromNode(req, url, method);
        const assets = {
          fetch: async (input) => {
            const assetRequest =
              typeof input === "string"
                ? new Request(input, { method, headers: request.headers })
                : input;
            return assetResponse(publicDir, assetRequest);
          },
        };
        const response = await homepage.onRequest({
          request,
          env: { ASSETS: assets },
          next: async (input) => {
            if (!input) return assetResponse(publicDir, request);
            const nextRequest =
              typeof input === "string"
                ? new Request(new URL(input, request.url), {
                    method,
                    headers: request.headers,
                  })
                : input;
            return assetResponse(publicDir, nextRequest);
          },
        });
        await writeWebResponse(req, res, response, headers);
        return;
      }

      const candidates = candidateFiles(publicDir, url.pathname);
      const found = candidates.find((file) => existsSync(file) && statSync(file).isFile());
      if (found) {
        const body = method === "HEAD" ? null : readFileSync(found);
        send(200, found, body);
        return;
      }

      const notFound = join(publicDir, "404.html");
      if (existsSync(notFound)) {
        const body = method === "HEAD" ? null : readFileSync(notFound);
        send(404, notFound, body, { "Content-Type": "text/html; charset=utf-8" });
        return;
      }
      send(404, null, "not found", { "Content-Type": "text/plain; charset=utf-8" });
    } catch (error) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(String(error?.message || error));
    }
  });

  await new Promise((resolveListen, reject) => {
    server.on("error", reject);
    server.listen(port, "127.0.0.1", resolveListen);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
  writeFileSync(paths.log, `${nowIso()} listening on 127.0.0.1:${port} run=${runId}\n`, {
    flag: "a",
  });
}

function extractTitle(html) {
  const match = html.match(/<title>([^<]*)<\/title>/i);
  return match ? match[1] : "";
}

function extractH1(html) {
  const match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  return match ? match[1].replace(/<[^>]+>/g, "").trim() : "";
}

function hasScript(html) {
  return /<script[\s>]/i.test(html);
}

function attr(html, name) {
  const quoted = html.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`, "i"));
  if (quoted) return quoted[1];
  const bare = html.match(new RegExp(`\\b${name}\\s*=\\s*([^\\s>]+)`, "i"));
  return bare ? bare[1] : "";
}

function homesteadSection(html) {
  const match = html.match(/<section\b[^>]*homestead-section[^>]*>/i);
  return match ? match[0] : "";
}

async function fetchPath(baseUrl, path, { method = "GET" } = {}) {
  const url = new URL(path, baseUrl);
  const response = await fetch(url, { method, redirect: "manual" });
  const headers = {};
  response.headers.forEach((value, key) => {
    headers[key] = value;
  });
  const body = method === "HEAD" ? "" : await response.text();
  return {
    url: url.toString(),
    path,
    status: response.status,
    headers,
    body,
    bytes: Buffer.byteLength(body),
  };
}

function summarizePage(result) {
  const html = result.body || "";
  const looksHtml = (result.headers["content-type"] || "").includes("text/html");
  return {
    path: result.path,
    status: result.status,
    contentType: result.headers["content-type"] || "",
    bytes: result.bytes,
    title: looksHtml ? extractTitle(html) : "",
    h1: looksHtml ? extractH1(html) : "",
    hasScript: looksHtml ? hasScript(html) : false,
    runHeader: result.headers["x-verify-lurk-jp-run"] || "",
  };
}

function assert(condition, message, failures) {
  if (!condition) failures.push(message);
}

async function waitUntilReady(baseUrl, runId, timeoutMs = 10000) {
  const start = Date.now();
  let lastError = "";
  while (Date.now() - start < timeoutMs) {
    try {
      const result = await fetchPath(baseUrl, "/");
      if (
        result.status === 200 &&
        extractTitle(result.body).includes("lurk") &&
        result.headers["x-verify-lurk-jp-run"] === runId
      ) {
        return result;
      }
      lastError = `status ${result.status} title ${extractTitle(result.body)}`;
    } catch (error) {
      lastError = error.message;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`server did not become ready: ${lastError}`);
}

function runBuild(runId, dryRun) {
  const hugo = hugoVersion();
  if (!hugo.ok) {
    fail("Hugo is not available on PATH. Install Hugo and rerun build.", {
      hint: "This repo builds with hugo --minify. Confirm with: hugo version",
      detail: hugo.error,
    });
  }
  const paths = pathsFor(runId);
  const command = [
    "hugo",
    "--minify",
    "--destination",
    paths.publicDir,
    "--cleanDestinationDir",
  ];
  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      runId,
      command: command.join(" "),
      destination: paths.publicDir,
      hugo: hugo.version,
    };
  }
  mkdirSync(paths.root, { recursive: true });
  mkdirSync(paths.evidence, { recursive: true });
  const result = spawnSync(command[0], command.slice(1), {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
  const log = `${result.stdout || ""}${result.stderr || ""}`;
  writeFileSync(join(paths.root, "build.log"), log);
  if (result.status !== 0) {
    fail("hugo --minify failed. Read the build log and fix the site before driving it.", {
      hint: `Read ${join(paths.root, "build.log")}`,
      status: result.status,
      log: log.slice(-2000),
    });
  }
  const indexPath = join(paths.publicDir, "index.html");
  if (!existsSync(indexPath)) {
    fail("Hugo finished but public/index.html is missing in the isolated build dir.", {
      hint: `Rebuild with: node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs build --run-id ${runId}`,
    });
  }
  return {
    ok: true,
    runId,
    command: command.join(" "),
    destination: paths.publicDir,
    hugo: hugo.version,
    indexBytes: statSync(indexPath).size,
    logPath: join(paths.root, "build.log"),
  };
}

async function cmdBuild(flags) {
  const runId = flags.runId || makeRunId();
  const result = runBuild(runId, flags.dryRun);
  if (!flags.dryRun) {
    const paths = pathsFor(runId);
    const previous = existsSync(paths.state) ? readJson(paths.state) : {};
    writeJson(paths.state, {
      ...previous,
      runId,
      repoRoot: REPO_ROOT,
      publicDir: paths.publicDir,
      evidenceDir: paths.evidence,
      builtAt: nowIso(),
      hugo: result.hugo,
    });
    mkdirSync(RUNS_ROOT, { recursive: true });
    writeFileSync(POINTER_PATH, `${runId}\n`);
    result.evidence = saveEvidence(runId, "build.json", result);
  }
  emit(result, flags);
}

async function cmdLaunch(flags) {
  const runId = flags.runId || readPointer() || makeRunId();
  const paths = pathsFor(runId);
  if (existsSync(paths.state)) {
    const existing = readJson(paths.state);
    if (existing.pid && pidAlive(existing.pid)) {
      fail(`Run ${runId} already has a live server on port ${existing.port}.`, {
        hint: `Drive it with doctor/check, or stop it with cleanup --run-id ${runId}. To start a second instance, pass a new --run-id.`,
        runId,
        port: existing.port,
        pid: existing.pid,
      });
    }
  }

  const port = flags.port || (await findFreePort(0));
  if (flags.port) {
    const free = await findFreePort(flags.port).catch(() => 0);
    if (free !== flags.port) {
      fail(`Port ${flags.port} is not free on 127.0.0.1.`, {
        hint: "Omit --port to bind an ephemeral free port, or pass a different --port.",
      });
    }
  }

  if (flags.dryRun) {
    emit(
      {
        ok: true,
        dryRun: true,
        runId,
        port,
        publicDir: paths.publicDir,
        evidenceDir: paths.evidence,
        plan: [
          `build with hugo --minify --destination ${paths.publicDir}`,
          `start node server on 127.0.0.1:${port}`,
          `write ${paths.state}`,
          `wait until GET / returns the homepage for run ${runId}`,
        ],
      },
      flags,
    );
  }

  const build = runBuild(runId, false);
  mkdirSync(paths.root, { recursive: true });
  mkdirSync(paths.evidence, { recursive: true });
  writeFileSync(paths.log, "");

  const child = spawn(
    process.execPath,
    [SCRIPT_PATH, "serve-worker", "--run-id", runId, "--port", String(port)],
    {
      cwd: REPO_ROOT,
      detached: true,
      stdio: ["ignore", "ignore", "ignore"],
      env: { ...process.env, VERIFY_LURK_JP_RUN_ID: runId },
    },
  );
  child.unref();

  const state = {
    runId,
    pid: child.pid,
    port,
    baseUrl: `http://127.0.0.1:${port}`,
    repoRoot: REPO_ROOT,
    publicDir: paths.publicDir,
    evidenceDir: paths.evidence,
    logPath: paths.log,
    startedAt: nowIso(),
    hugo: build.hugo,
    builtAt: nowIso(),
  };
  writeJson(paths.state, state);
  mkdirSync(RUNS_ROOT, { recursive: true });
  writeFileSync(POINTER_PATH, `${runId}\n`);

  try {
    const ready = await waitUntilReady(state.baseUrl, runId);
    const payload = {
      ok: true,
      runId,
      pid: child.pid,
      port,
      baseUrl: state.baseUrl,
      publicDir: paths.publicDir,
      evidenceDir: paths.evidence,
      ready: summarizePage(ready),
      hugo: build.hugo,
    };
    payload.evidence = saveEvidence(runId, "launch.json", payload);
    emit(payload, flags);
  } catch (error) {
    try {
      process.kill(child.pid, "SIGTERM");
    } catch {
      // The worker may already have exited.
    }
    fail(`Launch started PID ${child.pid} but the homepage never became ready.`, {
      hint: `Read ${paths.log}, then run cleanup --run-id ${runId} before retrying.`,
      detail: error.message,
      runId,
      pid: child.pid,
      port,
    });
  }
}

async function cmdDoctor(flags) {
  const hugo = hugoVersion();
  const runId = resolveRunId(flags, { required: false, allowMissingState: true });
  const report = {
    ok: true,
    hugo,
    redirectsJsonSet: Boolean(process.env.REDIRECTS_JSON),
    redirectsNote:
      "Production redirects come from runtime secret REDIRECTS_JSON. This tool never prints mapping values.",
    repoRoot: REPO_ROOT,
    skillDir: SKILL_DIR,
    runId: runId || null,
  };

  if (!hugo.ok) {
    report.ok = false;
    report.hint = "Install Hugo and confirm hugo version works.";
  }

  if (!runId) {
    report.ok = false;
    report.server = { up: false };
    report.hint = "No run is active. Launch first: node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs launch";
    emit(report, flags, 1);
  }

  const paths = pathsFor(runId);
  report.paths = paths;
  if (!existsSync(paths.state)) {
    report.ok = false;
    report.hint = `No state for ${runId}. Launch with --run-id ${runId}.`;
    emit(report, flags, 1);
  }

  const state = readJson(paths.state);
  const alive = pidAlive(state.pid);
  const indexPresent = existsSync(join(state.publicDir || paths.publicDir, "index.html"));
  report.build = {
    publicDir: state.publicDir,
    indexPresent,
    isolatedFromRepoPublic: relative(REPO_ROOT, state.publicDir || "").startsWith(".."),
  };
  report.server = {
    pid: state.pid,
    port: state.port,
    baseUrl: state.baseUrl,
    pidAlive: alive,
  };

  if (!alive) {
    report.ok = false;
    report.hint = `PID ${state.pid} is not running. Launch again with --run-id ${runId}, or cleanup leftover state.`;
  }
  if (!indexPresent) {
    report.ok = false;
    report.hint = "Isolated build is missing index.html. Run build or launch.";
  }

  if (alive && state.baseUrl) {
    try {
      const home = await fetchPath(state.baseUrl, "/");
      report.server.homepageStatus = home.status;
      report.server.ownedByThisRun =
        home.headers["x-verify-lurk-jp-run"] === runId;
      report.server.title = extractTitle(home.body);
      if (home.status !== 200 || !report.server.ownedByThisRun) {
        report.ok = false;
        report.hint =
          "The port answered but the response is not from this run. Do not drive it. Cleanup this run and launch again.";
      }
    } catch (error) {
      report.ok = false;
      report.server.fetchError = error.message;
      report.hint = "The recorded server PID is alive but HTTP failed. Run cleanup, then launch.";
    }
  }

  if (existsSync(paths.evidence) || !flags.dryRun) {
    mkdirSync(paths.evidence, { recursive: true });
    report.evidence = saveEvidence(runId, "doctor.json", report);
  }
  emit(report, flags, report.ok ? 0 : 1);
}

async function requireHealthy(flags) {
  const runId = resolveRunId(flags);
  const state = loadState(runId);
  if (!pidAlive(state.pid)) {
    fail(`Server PID ${state.pid} for run ${runId} is not running.`, {
      hint: `Run launch --run-id ${runId} before driving the site.`,
      runId,
    });
  }
  const home = await fetchPath(state.baseUrl, "/");
  if (home.headers["x-verify-lurk-jp-run"] !== runId) {
    fail("The recorded port is not owned by this verification run.", {
      hint: "Do not drive a shared or foreign server. Cleanup this run and launch again.",
      runId,
    });
  }
  return { runId, state };
}

async function cmdInspect(flags) {
  const { runId, state } = await requireHealthy(flags);
  const path = flags.path || "/";
  const result = await fetchPath(state.baseUrl, path);
  const payload = {
    ok: result.status > 0 && result.status < 500,
    runId,
    ...summarizePage(result),
    headers: result.headers,
  };
  payload.evidence = saveEvidence(
    runId,
    `inspect-${path.replace(/[^\w.-]+/g, "_") || "root"}.json`,
    payload,
  );
  emit(payload, flags, payload.ok ? 0 : 1);
}

function listBuiltRoutes(publicDir) {
  const routes = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      const st = statSync(full);
      if (st.isDirectory()) walk(full);
      else {
        const rel = `/${relative(publicDir, full).split(sep).join("/")}`;
        if (rel.endsWith("/index.html")) {
          routes.push(rel.slice(0, -"index.html".length) || "/");
        } else if (rel === "/404.html") {
          routes.push("/404.html");
        } else if (!rel.endsWith(".html")) {
          routes.push(rel);
        }
      }
    }
  };
  walk(publicDir);
  return [...new Set(routes)].sort();
}

async function cmdRoutes(flags) {
  const { runId, state } = await requireHealthy(flags);
  const routes = listBuiltRoutes(state.publicDir);
  const results = [];
  for (const route of routes) {
    const fetched = await fetchPath(state.baseUrl, route === "/404.html" ? "/404.html" : route);
    results.push(summarizePage(fetched));
  }
  const payload = {
    ok: results.every((item) => item.status === 200),
    runId,
    count: results.length,
    routes: results,
  };
  payload.evidence = saveEvidence(runId, "routes.json", payload);
  emit(payload, flags, payload.ok ? 0 : 1);
}

function collectHrefs(html) {
  const hrefs = [];
  const re = /href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi;
  let match;
  while ((match = re.exec(html))) {
    hrefs.push(match[1] || match[2] || match[3]);
  }
  return hrefs;
}

async function cmdLinks(flags) {
  const { runId, state } = await requireHealthy(flags);
  const seeds = ["/", "/blog/", "/tools/", "/about/", "/colophon/", "/rss/", "/tags/"];
  const seen = new Set();
  const internal = [];
  const external = [];
  const broken = [];

  for (const seed of seeds) {
    const page = await fetchPath(state.baseUrl, seed);
    for (const href of collectHrefs(page.body)) {
      if (!href || href.startsWith("#") || href.startsWith("mailto:")) continue;
      if (/^https?:\/\//i.test(href)) {
        if (href.startsWith("https://lurk.jp")) {
          const local = href.replace("https://lurk.jp", "") || "/";
          if (!seen.has(local)) {
            seen.add(local);
            internal.push(local);
          }
        } else external.push(href);
        continue;
      }
      const local = href.split("#")[0];
      if (!local || seen.has(local)) continue;
      seen.add(local);
      internal.push(local);
    }
  }

  const checked = [];
  for (const path of internal) {
    const result = await fetchPath(state.baseUrl, path);
    const row = { path, status: result.status };
    checked.push(row);
    if (result.status >= 400) broken.push(row);
  }

  const payload = {
    ok: broken.length === 0,
    runId,
    internalChecked: checked,
    external,
    broken,
  };
  payload.evidence = saveEvidence(runId, "links.json", payload);
  emit(payload, flags, payload.ok ? 0 : 1);
}

async function cmdHeaders(flags) {
  const { runId, state } = await requireHealthy(flags);
  const path = flags.path || "/";
  const result = await fetchPath(state.baseUrl, path);
  const payload = {
    ok: result.status > 0,
    runId,
    path,
    status: result.status,
    headers: result.headers,
  };
  payload.evidence = saveEvidence(
    runId,
    `headers-${path.replace(/[^\w.-]+/g, "_") || "root"}.json`,
    payload,
  );
  emit(payload, flags);
}

async function cmdWeight(flags) {
  const { runId, state } = await requireHealthy(flags);
  const scene = await loadSceneModule();
  const cssDir = join(state.publicDir, "css");
  const cssFiles = readdirSync(cssDir).filter((name) => name.endsWith(".css"));
  const seasons = ["winter", "spring", "summer", "autumn"];
  const times = ["day", "night"];
  const homes = [
    { lang: "en", file: "index.html" },
    { lang: "ja", file: join("ja", "index.html") },
    { lang: "es", file: join("es", "index.html") },
  ];
  const report = [];
  let ok = cssFiles.length === 2;
  for (const home of homes) {
    const indexHtml = readFileSync(join(state.publicDir, home.file), "utf8");
    for (const season of seasons) {
      for (const time of times) {
        const filtered = scene.applyScene(indexHtml, season, time);
        const refs = [...filtered.matchAll(/<link\b[^>]*>/gi)]
          .map((match) => match[0])
          .filter((tag) => /\brel\s*=\s*(?:"[^"]*(?:stylesheet|icon)[^"]*"|'[^']*(?:stylesheet|icon)[^']*'|[^\s>]*(?:stylesheet|icon)[^\s>]*)/i.test(tag))
          .map((tag) => {
            const href = tag.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
            return href ? (href[1] || href[2] || href[3] || "").split("?")[0] : "";
          })
          .filter(Boolean);
        const unique = [...new Set(refs)];
        let total = Buffer.byteLength(filtered);
        for (const ref of unique) {
          total += statSync(join(state.publicDir, ref.replace(/^\//, ""))).size;
        }
        const duplicates = refs.filter((ref, index) => refs.indexOf(ref) !== index);
        report.push({
          lang: home.lang,
          season,
          time,
          bytes: total,
          underBudget: total < BUDGET_BYTES,
          refs: unique,
          duplicates,
        });
        if (total >= BUDGET_BYTES || duplicates.length) ok = false;
        if (unique.some((ref) => ref.includes("favicon.ico"))) ok = false;
      }
    }
  }
  const payload = {
    ok,
    runId,
    budgetBytes: BUDGET_BYTES,
    cssFiles,
    scenes: report,
  };
  payload.evidence = saveEvidence(runId, "weight.json", payload);
  emit(payload, flags, ok ? 0 : 1);
}

async function checkHome(state) {
  const failures = [];
  const home = await fetchPath(state.baseUrl, "/");
  assert(home.status === 200, `GET / expected 200, got ${home.status}`, failures);
  assert(extractTitle(home.body) === "lurk's internet corner", "homepage title mismatch", failures);
  assert(extractH1(home.body) === "lurk", "homepage h1 should be lurk", failures);
  assert(home.body.includes('aria-label=primary') || home.body.includes('aria-label="primary"'), "primary nav missing", failures);
  assert(home.body.includes("skip to content"), "skip link missing", failures);
  assert(home.body.includes("homestead-section"), "homestead scene missing", failures);
  assert(!hasScript(home.body), "homepage must not include script tags", failures);
  assert(home.body.includes('href=/blog/') || home.body.includes('href="/blog/"'), "nav blog link missing", failures);
  assert(/property="?og:image"? content="?https:\/\/lurk\.jp\/hotlink-ok\/og\.png"?/.test(home.body), "homepage og:image should be https://lurk.jp/hotlink-ok/og.png", failures);
  assert(/property="?og:type"? content="?website"?/.test(home.body), "homepage og:type should be website", failures);
  assert(/name="?twitter:card"? content="?summary_large_image"?/.test(home.body), "homepage twitter:card missing", failures);
  assert(!home.body.includes("heading-anchor"), "homepage titles should not include heading anchors", failures);
  const og = await fetchPath(state.baseUrl, "/hotlink-ok/og.png");
  assert(og.status === 200, `GET /hotlink-ok/og.png expected 200, got ${og.status}`, failures);
  assert((og.headers["content-type"] || "").includes("image/png"), "/hotlink-ok/og.png should be image/png", failures);

  const summerDay = await fetchPath(state.baseUrl, "/?season=summer&time=day");
  const section = homesteadSection(summerDay.body);
  assert(attr(section, "data-season") === "summer", "season override did not set data-season=summer", failures);
  assert(attr(section, "data-time") === "day", "time override did not set data-time=day", failures);
  assert(summerDay.body.includes('id="sun"') || summerDay.body.includes("id=sun"), "day scene should keep the sun", failures);
  assert(!summerDay.body.includes('id="moon"') && !summerDay.body.includes("id=moon"), "day scene should drop the moon", failures);

  const winterNight = await fetchPath(state.baseUrl, "/?season=winter&time=night");
  assert(winterNight.body.includes('id="moon"') || winterNight.body.includes("id=moon"), "night scene should keep the moon", failures);
  assert(!winterNight.body.includes('id="sun"') && !winterNight.body.includes("id=sun "), "night scene should drop the sun", failures);

  return {
    feature: "home",
    ok: failures.length === 0,
    failures,
    pages: [summarizePage(home), summarizePage(summerDay), summarizePage(winterNight)],
  };
}

async function checkBlog(state) {
  const failures = [];
  const list = await fetchPath(state.baseUrl, "/blog/");
  assert(list.status === 200, `GET /blog/ expected 200, got ${list.status}`, failures);
  assert(extractH1(list.body) === "blog", "blog h1 mismatch", failures);
  for (const slug of [
    "/blog/hello-world/",
    "/blog/mikrotik-dual-wan-failover/",
    "/blog/mikrotik-wireguard-pbr/",
    "/blog/junos-vlan-irb-routing-instances/",
  ]) {
    assert(list.body.includes(slug), `blog list missing ${slug}`, failures);
  }
  const post = await fetchPath(state.baseUrl, "/blog/hello-world/");
  assert(post.status === 200, "hello-world post missing", failures);
  assert(extractH1(post.body) === "Hello, world", "hello-world h1 mismatch", failures);
  assert(post.body.includes("/tags/meta/"), "hello-world should link tag meta", failures);
  assert(!hasScript(post.body), "blog post must not include script tags", failures);
  assert(/property="?og:type"? content="?article"?/.test(post.body), "blog post og:type should be article", failures);
  const headed = await fetchPath(state.baseUrl, "/blog/mikrotik-dual-wan-failover/");
  assert(headed.status === 200, "dual-wan post missing", failures);
  assert(headed.body.includes("heading-anchor"), "blog h2/h3 headings should include anchor links", failures);
  assert(headed.body.includes('aria-label="Link to ') || headed.body.includes("aria-label=\"Link to "), "heading anchors need an aria-label", failures);

  const feed = await fetchPath(state.baseUrl, "/blog/index.xml");
  assert(feed.status === 200, "RSS feed missing", failures);
  assert(feed.body.includes("<rss"), "RSS root element missing", failures);
  assert(feed.body.includes("Hello, world"), "RSS missing Hello, world", failures);
  assert(
    (feed.headers["content-type"] || "").includes("xml") || feed.body.includes("<rss"),
    "RSS content type unexpected",
    failures,
  );

  const rssPage = await fetchPath(state.baseUrl, "/rss/");
  assert(rssPage.body.includes("/blog/index.xml"), "/rss/ should link the feed", failures);

  const tags = await fetchPath(state.baseUrl, "/tags/");
  assert(tags.body.includes("/tags/mikrotik/"), "tags index missing mikrotik", failures);
  const mikrotik = await fetchPath(state.baseUrl, "/tags/mikrotik/");
  assert(mikrotik.body.includes("/blog/mikrotik-dual-wan-failover/"), "mikrotik tag missing dual-wan post", failures);

  return {
    feature: "blog-and-rss",
    ok: failures.length === 0,
    failures,
    pages: [summarizePage(list), summarizePage(post), summarizePage(feed), summarizePage(rssPage)],
  };
}

async function checkTools(state) {
  const failures = [];
  const page = await fetchPath(state.baseUrl, "/tools/");
  assert(page.status === 200, `GET /tools/ expected 200, got ${page.status}`, failures);
  assert(extractH1(page.body) === "tools", "tools h1 mismatch", failures);
  for (const href of [
    "https://paste.lurk.jp",
    "https://short.lurk.jp",
    "https://ip.lurk.jp",
    "https://qr.lurk.jp",
    "https://cidr.lurk.jp",
    "https://sats.lurk.jp",
    "https://pay.lurk.jp",
  ]) {
    assert(page.body.includes(href), `tools page missing ${href}`, failures);
  }
  assert(!hasScript(page.body), "tools page must not include script tags", failures);
  assert(page.body.includes("BTC, sats, EUR and USD converter and mempool fees"), "sats line should mention conversion and mempool fees", failures);
  assert(page.body.includes("pay me over lightning"), "pay line should stay unchanged", failures);
  assert(!page.body.includes("heading-anchor"), "tools headings should not include heading anchors", failures);
  return { feature: "tools", ok: failures.length === 0, failures, pages: [summarizePage(page)] };
}

async function checkAbout(state) {
  const failures = [];
  const about = await fetchPath(state.baseUrl, "/about/");
  const colophon = await fetchPath(state.baseUrl, "/colophon/");
  assert(about.status === 200, "GET /about/ failed", failures);
  assert(extractH1(about.body) === "about", "about h1 mismatch", failures);
  assert(about.body.includes("https://github.com/lurkerth"), "about missing github link", failures);
  assert(about.body.includes("/colophon/"), "about missing colophon link", failures);
  assert(about.body.includes("/rss/"), "about missing rss link", failures);
  assert(colophon.status === 200, "GET /colophon/ failed", failures);
  assert(extractH1(colophon.body) === "colophon", "colophon h1 mismatch", failures);
  assert(colophon.body.includes("Hugo"), "colophon should mention Hugo", failures);
  assert(colophon.body.includes("no client-side JavaScript") || colophon.body.includes("No web fonts"), "colophon should describe the static build", failures);
  assert(colophon.body.includes("100 KiB"), "colophon should mention the 100 KiB homepage budget", failures);
  return {
    feature: "about-and-colophon",
    ok: failures.length === 0,
    failures,
    pages: [summarizePage(about), summarizePage(colophon)],
  };
}

async function checkErrors(state) {
  const failures = [];
  const missing = await fetchPath(state.baseUrl, "/this-route-does-not-exist/");
  assert(missing.status === 404, `missing route expected 404, got ${missing.status}`, failures);
  assert(extractH1(missing.body) === "404", "404 page h1 mismatch", failures);
  assert(missing.body.includes("page not found."), "404 body copy missing", failures);
  assert(missing.body.includes("noindex"), "404 should set robots noindex", failures);

  const home = await fetchPath(state.baseUrl, "/");
  const csp = home.headers["content-security-policy"] || "";
  assert(csp.includes("script-src 'none'"), "CSP should set script-src none", failures);
  assert((home.headers["x-frame-options"] || "") === "DENY", "X-Frame-Options should be DENY", failures);
  assert((home.headers["x-content-type-options"] || "") === "nosniff", "X-Content-Type-Options should be nosniff", failures);

  const robots = await fetchPath(state.baseUrl, "/robots.txt");
  assert(robots.status === 200 && robots.body.includes("Sitemap: https://lurk.jp/sitemap.xml"), "robots.txt mismatch", failures);
  const security = await fetchPath(state.baseUrl, "/.well-known/security.txt");
  assert(security.status === 200 && security.body.includes("Contact: mailto:security@lurk.jp"), "security.txt mismatch", failures);
  const sitemap = await fetchPath(state.baseUrl, "/sitemap.xml");
  assert(sitemap.status === 200 && sitemap.body.includes("https://lurk.jp/blog/"), "sitemap missing blog", failures);

  return {
    feature: "error-pages-and-headers",
    ok: failures.length === 0,
    failures,
    pages: [summarizePage(missing), summarizePage(home), summarizePage(robots), summarizePage(security)],
    headers: {
      contentSecurityPolicy: csp,
      xFrameOptions: home.headers["x-frame-options"] || "",
    },
  };
}

const CHECKERS = {
  home: checkHome,
  "blog-and-rss": checkBlog,
  tools: checkTools,
  "about-and-colophon": checkAbout,
  "error-pages-and-headers": checkErrors,
};

const SCREENSHOT_VIEWPORTS = [
  { name: "desktop", width: 1280, height: 800 },
  { name: "mobile", width: 390, height: 844 },
];
const SCREENSHOT_PAGES = [
  { id: "home", path: "/" },
  { id: "blog", path: "/blog/" },
  { id: "tools", path: "/tools/" },
  { id: "about", path: "/about/" },
  { id: "colophon", path: "/colophon/" },
  { id: "blog-post", path: "/blog/junos-vlan-irb-routing-instances/" },
  { id: "home-ja", path: "/?lang=ja" },
  { id: "blog-ja", path: "/blog/?lang=ja" },
  { id: "tools-ja", path: "/tools/?lang=ja" },
  { id: "about-ja", path: "/about/?lang=ja" },
  { id: "colophon-ja", path: "/colophon/?lang=ja" },
  { id: "blog-post-ja", path: "/blog/junos-vlan-irb-routing-instances/?lang=ja" },
  { id: "home-es", path: "/?lang=es" },
  { id: "blog-es", path: "/blog/?lang=es" },
  { id: "tools-es", path: "/tools/?lang=es" },
  { id: "about-es", path: "/about/?lang=es" },
  { id: "colophon-es", path: "/colophon/?lang=es" },
  { id: "blog-post-es", path: "/blog/junos-vlan-irb-routing-instances/?lang=es" },
  { id: "og", path: "/hotlink-ok/og.png" },
];

function chromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  return candidates.find((path) => existsSync(path)) || "";
}

async function loadPlaywright() {
  const localEntry = join(SKILL_DIR, "node_modules", "playwright", "index.js");
  try {
    return await import("playwright");
  } catch {
    if (existsSync(localEntry)) {
      return import(pathToFileURL(localEntry).href);
    }
    fail("Playwright is required for screenshots.", {
      hint: "Run npm install --prefix .cursor/skills/verify-lurk-jp, then rerun check.",
    });
  }
}

async function captureScreenshots(state, runId) {
  const failures = [];
  const shots = [];
  const evidenceDir = pathsFor(runId).evidence;
  mkdirSync(evidenceDir, { recursive: true });
  const playwright = await loadPlaywright();
  const executablePath = chromeExecutable();
  const browser = await playwright.chromium.launch({
    headless: true,
    executablePath: executablePath || undefined,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  try {
    for (const viewport of SCREENSHOT_VIEWPORTS) {
      const mobile = viewport.name === "mobile";
      const context = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
        deviceScaleFactor: 1,
        isMobile: mobile,
        hasTouch: mobile,
      });
      const page = await context.newPage();
      const consoleErrors = [];
      page.on("pageerror", (error) => consoleErrors.push(String(error)));
      page.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      });
      for (const target of SCREENSHOT_PAGES) {
        consoleErrors.length = 0;
        const url = new URL(target.path, state.baseUrl).toString();
        const response = await page.goto(url, { waitUntil: "load" });
        const status = response ? response.status() : 0;
        assert(status === 200, `${target.path} screenshot expected 200, got ${status}`, failures);
        if (target.id !== "og" && consoleErrors.length) {
          assert(false, `${target.path} console/CSP errors: ${consoleErrors.join(" | ")}`, failures);
        }
        if (target.id === "blog-post" || target.id === "blog-post-ja" || target.id === "blog-post-es") {
          const heading = page.locator("h2").first();
          if (await heading.count()) {
            await heading.scrollIntoViewIfNeeded();
            if (!mobile) await heading.hover();
            if (!mobile) await page.waitForTimeout(200);
          }
          const anchors = page.locator("a.heading-anchor");
          assert((await anchors.count()) > 0, "blog post screenshot page is missing heading anchors", failures);
          const opacity = await heading.locator("a.heading-anchor").evaluate((node) => getComputedStyle(node).opacity);
          assert(
            Number(opacity) > 0,
            `${viewport.name} heading anchor stayed hidden (opacity ${opacity})`,
            failures,
          );
        }
        if (target.id === "tools") {
          const body = await page.locator("body").innerText();
          assert(
            body.includes("BTC, sats, EUR and USD converter and mempool fees"),
            "tools screenshot page is missing the sats mempool copy",
            failures,
          );
        }
        if (target.id === "home-ja" || target.id === "blog-post-ja") {
          const lang = await page.locator("html").getAttribute("lang");
          assert(lang === "ja", `${target.path} should render lang=ja, got ${lang}`, failures);
          const font = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
          assert(
            /Hiragino|Yu Gothic|Noto Sans JP|Meiryo|WenQuanYi|Droid Sans Fallback/i.test(font),
            `${target.path} Japanese font stack missing: ${font}`,
            failures,
          );
        }
        if (target.id === "home-es" || target.id === "blog-post-es") {
          const lang = await page.locator("html").getAttribute("lang");
          assert(lang === "es", `${target.path} should render lang=es, got ${lang}`, failures);
        }
        if (target.id === "home") {
          const house = page.locator("section.homestead-section");
          assert((await house.count()) === 1, "homepage house missing", failures);
        }
        if (target.id === "home-ja" || target.id === "home-es") {
          const house = page.locator("section.homestead-section");
          assert((await house.count()) === 1, `${target.path} house missing`, failures);
        }
        if (target.id !== "og") {
          const overflow = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
          }));
          assert(
            overflow.scrollWidth <= overflow.clientWidth + 1,
            `${target.path} ${viewport.name} has horizontal overflow (${overflow.scrollWidth} > ${overflow.clientWidth})`,
            failures,
          );
        }
        const file = join(evidenceDir, `${target.id}-${viewport.name}.png`);
        await page.screenshot({
          path: file,
          fullPage:
            target.id === "tools" ||
            target.id === "home" ||
            target.id === "home-ja" ||
            target.id === "home-es" ||
            target.id === "blog-post" ||
            target.id === "blog-post-ja" ||
            target.id === "blog-post-es",
        });
        shots.push({
          id: target.id,
          path: target.path,
          viewport: viewport.name,
          width: viewport.width,
          height: viewport.height,
          file,
          status,
        });
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
  return {
    ok: failures.length === 0,
    browserPasses: 1,
    viewports: SCREENSHOT_VIEWPORTS,
    shots,
    failures,
  };
}

async function cmdScreenshots(flags) {
  const { runId, state } = await requireHealthy(flags);
  const screenshots = await captureScreenshots(state, runId);
  const payload = { runId, ...screenshots };
  payload.evidence = saveEvidence(runId, "screenshots.json", payload);
  emit(payload, flags, payload.ok ? 0 : 1);
}

async function cmdCheck(flags) {
  const { runId, state } = await requireHealthy(flags);
  const feature = flags.feature || "all";
  const names = feature === "all" ? FEATURES : [feature];
  if (feature !== "all" && !CHECKERS[feature]) {
    fail(`Unknown feature ${feature}.`, {
      hint: `Use --feature with one of: ${FEATURES.join(", ")}, or all.`,
    });
  }
  const results = [];
  for (const name of names) results.push(await CHECKERS[name](state));
  const takeShots =
    flags.screenshots === true || (feature === "all" && flags.screenshots !== false);
  const screenshots = takeShots ? await captureScreenshots(state, runId) : null;
  const payload = {
    ok: results.every((item) => item.ok) && (!screenshots || screenshots.ok),
    runId,
    feature,
    results,
    screenshots,
  };
  payload.evidence = saveEvidence(runId, `check-${feature}.json`, payload);
  emit(payload, flags, payload.ok ? 0 : 1);
}

async function cmdCleanup(flags) {
  const runId = resolveRunId(flags);
  const paths = pathsFor(runId);
  const state = existsSync(paths.state) ? readJson(paths.state) : null;
  const pid = state?.pid || null;
  const plan = {
    ok: true,
    dryRun: flags.dryRun,
    runId,
    pid,
    actions: [],
    preservedEvidence: paths.evidence,
  };

  if (pid && pidAlive(pid)) {
    plan.actions.push(`SIGTERM pid ${pid}`);
  } else if (pid) {
    plan.actions.push(`pid ${pid} already stopped`);
  } else {
    plan.actions.push("no pid recorded");
  }
  plan.actions.push(`remove ${paths.state} if present`);
  plan.actions.push(`remove isolated build ${paths.publicDir}`);
  plan.actions.push(`keep evidence at ${paths.evidence}`);

  if (flags.dryRun) emit(plan, flags);

  if (pid && pidAlive(pid)) {
    try {
      process.kill(pid, "SIGTERM");
    } catch (error) {
      fail(`Failed to SIGTERM pid ${pid}.`, {
        hint: "Cleanup kills only the PID recorded in state.json. Do not kill by process name.",
        detail: error.message,
      });
    }
    const start = Date.now();
    while (pidAlive(pid) && Date.now() - start < 3000) {
      await new Promise((r) => setTimeout(r, 50));
    }
    if (pidAlive(pid)) {
      process.kill(pid, "SIGKILL");
    }
  }

  if (existsSync(paths.state)) rmSync(paths.state);
  if (existsSync(paths.publicDir)) rmSync(paths.publicDir, { recursive: true, force: true });
  if (readPointer() === runId && existsSync(POINTER_PATH)) rmSync(POINTER_PATH);

  const evidenceStillThere = existsSync(paths.evidence);
  const payload = {
    ...plan,
    dryRun: false,
    pidAliveAfter: pid ? pidAlive(pid) : false,
    evidenceExists: evidenceStillThere,
    evidenceFiles: evidenceStillThere ? readdirSync(paths.evidence) : [],
  };
  if (evidenceStillThere) {
    payload.evidence = saveEvidence(runId, "cleanup.json", payload);
  }
  if (payload.pidAliveAfter) {
    payload.ok = false;
    payload.hint = `PID ${pid} is still alive after cleanup. Inspect that PID only. Do not kill by process name.`;
    emit(payload, flags, 1);
  }
  emit(payload, flags);
}

async function cmdServeWorker(flags) {
  const runId = flags.runId;
  const port = flags.port;
  if (!runId || !port) {
    fail("serve-worker requires --run-id and --port.");
  }
  const paths = pathsFor(runId);
  await startWorker(runId, port, paths.publicDir);
}

async function main() {
  const { flags, rest } = parseArgs(process.argv.slice(2));
  const command = rest[0] || (flags.help ? "help" : "");
  if (!command || command === "help" || flags.help) {
    process.stdout.write(HELP);
    process.exit(0);
  }

  if (command === "serve-worker") return cmdServeWorker(flags);
  if (command === "build") return cmdBuild(flags);
  if (command === "launch" || command === "serve") return cmdLaunch(flags);
  if (command === "doctor") return cmdDoctor(flags);
  if (command === "check") return cmdCheck(flags);
  if (command === "screenshots") return cmdScreenshots(flags);
  if (command === "inspect") return cmdInspect(flags);
  if (command === "routes") return cmdRoutes(flags);
  if (command === "links") return cmdLinks(flags);
  if (command === "headers") return cmdHeaders(flags);
  if (command === "weight") return cmdWeight(flags);
  if (command === "cleanup") return cmdCleanup(flags);

  fail(`Unknown command ${command}.`, {
    hint: "Run with --help for the command list.",
  });
}

main().catch((error) => {
  fail(error.message || String(error), {
    hint: "Run doctor, then cleanup the run you started, then launch again.",
  });
});
