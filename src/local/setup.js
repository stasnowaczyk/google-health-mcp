#!/usr/bin/env node
// One-time setup wizard: connects your Google account, stores tokens in the
// macOS Keychain and registers the server in Claude Desktop.
//
//   ./health setup    connect (or reconnect) your account
//   ./health status   check the connection
//   ./health logout   revoke access and delete stored tokens

import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

import { AUTH_URL, REDIRECT_PORT, REDIRECT_URI, REVOKE_URL, SCOPES, CLAUDE_CONFIG_PATH, CLAUDE_SERVER_KEY } from "./config.js";
import { loadSecrets, saveSecrets, deleteSecrets } from "./keychain.js";
import { createClient } from "../core/client.js";
import { exchangeCode, getAccessToken, REAUTH_HINT } from "./auth.js";
const { getIdentity } = createClient({ getAccessToken, reauthHint: REAUTH_HINT });

const SERVER_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "server.js");
const PACKAGE_NAME = JSON.parse(fs.readFileSync(new URL("../../package.json", import.meta.url), "utf8")).name;

const c = { g: (s) => `\x1b[32m${s}\x1b[0m`, r: (s) => `\x1b[31m${s}\x1b[0m`, b: (s) => `\x1b[1m${s}\x1b[0m`, d: (s) => `\x1b[2m${s}\x1b[0m` };
const say = (s = "") => console.log(s);

// ---------- credentials ----------

function readCredentialsFile(input) {
  const p = input.replace(/^['"]|['"]$/g, "").replace(/\\ /g, " ").replace(/^~/, process.env.HOME);
  if (!p.endsWith(".json") || !fs.existsSync(p)) return null;
  const j = JSON.parse(fs.readFileSync(p, "utf8"));
  const k = j.web || j.installed || j;
  return k.client_id && k.client_secret ? { clientId: k.client_id, clientSecret: k.client_secret } : null;
}

async function askCredentials(rl, existing) {
  if (existing?.clientId) {
    const reuse = (await rl.question(`Use the saved Client ID (${existing.clientId.slice(0, 12)}…)? [Y/n] `)).trim().toLowerCase();
    if (reuse === "" || reuse === "y" || reuse === "t") return { clientId: existing.clientId, clientSecret: existing.clientSecret };
  }
  say(c.d("Drag the JSON file downloaded from Google Cloud into this window, or paste the Client ID."));
  const first = (await rl.question("JSON file or Client ID: ")).trim();
  const fromFile = readCredentialsFile(first);
  if (fromFile) {
    say(c.g("✓ Credentials loaded from file."));
    return fromFile;
  }
  if (!first.endsWith(".apps.googleusercontent.com")) throw new Error("That does not look like a Client ID (it should end with .apps.googleusercontent.com).");
  const clientSecret = (await rl.question("Client Secret: ")).trim();
  if (!clientSecret) throw new Error("Client Secret is required.");
  return { clientId: first, clientSecret };
}

// ---------- browser consent ----------

function waitForCode(state) {
  return new Promise((resolve, reject) => {
    const handler = (req, res) => {
      const url = new URL(req.url, REDIRECT_URI);
      if (url.pathname !== "/oauth/callback") {
        res.writeHead(404).end();
        return;
      }
      const page = (title, msg) =>
        `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font-family:-apple-system,sans-serif;max-width:520px;margin:80px auto;text-align:center"><h2>${title}</h2><p>${msg}</p></body>`;
      const err = url.searchParams.get("error");
      const code = url.searchParams.get("code");
      if (err || !code || url.searchParams.get("state") !== state) {
        res.writeHead(400, { "Content-Type": "text/html" }).end(page("Could not connect", `Reason: ${err || "invalid response"}. Go back to Terminal.`));
        srv.close();
        reject(new Error(`Sign-in aborted: ${err || "invalid response"}`));
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html" }).end(page("✅ Google Health connected", "You can close this tab and go back to Terminal."));
      srv.close();
      resolve(code);
    };
    // "localhost" may resolve to IPv4 or IPv6: listen on both loopbacks only.
    const servers = ["127.0.0.1", "::1"].map((host) => {
      const s = http.createServer(handler);
      s.on("error", (e) => {
        if (e.code === "EADDRINUSE") reject(new Error(`Port ${REDIRECT_PORT} is in use. Close the program using it and try again.`));
        // EADDRNOTAVAIL on ::1 just means no IPv6 loopback; IPv4 is enough.
      });
      s.listen(REDIRECT_PORT, host);
      return s;
    });
    const srv = { close: () => servers.forEach((s) => s.close()) };
    setTimeout(() => {
      srv.close();
      reject(new Error("No sign-in within 5 minutes. Run: npx -y @stasnowaczyk/google-health-mcp setup"));
    }, 5 * 60_000).unref();
  });
}

function authUrl(clientId, state) {
  const u = new URL(AUTH_URL);
  u.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return u.toString();
}

// ---------- Claude Desktop ----------

function registerInClaude() {
  let cfg = {};
  if (fs.existsSync(CLAUDE_CONFIG_PATH)) {
    const raw = fs.readFileSync(CLAUDE_CONFIG_PATH, "utf8");
    cfg = raw.trim() ? JSON.parse(raw) : {};
    fs.writeFileSync(`${CLAUDE_CONFIG_PATH}.bak`, raw);
  } else {
    fs.mkdirSync(path.dirname(CLAUDE_CONFIG_PATH), { recursive: true });
  }
  cfg.mcpServers ||= {};
  // Run via npx: the npx cache can be cleared, so point Claude at the published package instead of a cached path.
  const viaNpx = SERVER_PATH.includes(`${path.sep}_npx${path.sep}`);
  cfg.mcpServers[CLAUDE_SERVER_KEY] = viaNpx
    ? { command: path.join(path.dirname(process.execPath), "npx"), args: ["-y", PACKAGE_NAME] }
    : { command: process.execPath, args: [SERVER_PATH] };
  fs.writeFileSync(CLAUDE_CONFIG_PATH, JSON.stringify(cfg, null, 2) + "\n");
}

// ---------- commands ----------

async function status() {
  const s = await loadSecrets();
  if (!s?.refreshToken) {
    say(c.r("✗ Not connected.") + " Run: npx -y @stasnowaczyk/google-health-mcp setup");
    return;
  }
  try {
    const id = await getIdentity();
    say(c.g("✓ Connected to Google Health") + c.d(` (since ${s.connectedAt?.slice(0, 10) || "?"}, user ${id.healthUserId || "?"})`));
  } catch (e) {
    say(c.r("✗ ") + e.message);
  }
  const cfg = fs.existsSync(CLAUDE_CONFIG_PATH) ? JSON.parse(fs.readFileSync(CLAUDE_CONFIG_PATH, "utf8")) : {};
  say(cfg.mcpServers?.[CLAUDE_SERVER_KEY] ? c.g("✓ Registered in Claude Desktop") : c.r("✗ Not in Claude Desktop") + " (run: npx -y @stasnowaczyk/google-health-mcp setup)");
}

async function logout() {
  const s = await loadSecrets();
  if (s?.refreshToken) await fetch(`${REVOKE_URL}?token=${encodeURIComponent(s.refreshToken)}`, { method: "POST" }).catch(() => {});
  await deleteSecrets();
  say(c.g("✓ Access revoked, tokens removed from the Keychain."));
}

async function setup() {
  say(c.b("\nGoogle Health MCP — one-time setup\n"));
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const existing = await loadSecrets();
    const fileArg = process.argv.slice(2).find((a) => a.endsWith(".json"));
    const creds = (fileArg && readCredentialsFile(fileArg)) || (await askCredentials(rl, existing));

    const state = crypto.randomBytes(16).toString("hex");
    const url = authUrl(creds.clientId, state);
    const codePromise = waitForCode(state);
    say("\nOpening your browser. Sign in with the Google account you use for Fitbit and tick " + c.b("every") + " permission.");
    say("If you see \"Google hasn't verified this app\", click " + c.b("Advanced → Go to … (unsafe)") + ": it is your own app.\n");
    say(c.d(`If the browser did not open, go to:\n${url}\n`));
    execFile("open", [url]);
    rl.close();

    const code = await codePromise;
    const tokens = await exchangeCode({ ...creds, code });
    const granted = tokens.scope?.split(" ") || [];
    const missing = SCOPES.filter((s) => !granted.includes(s));

    await saveSecrets({ ...creds, ...tokens, connectedAt: new Date().toISOString() });
    say(c.g("✓ Signed in. Tokens stored securely in the macOS Keychain."));
    if (missing.length) say(c.r("! Not every permission was granted: ") + missing.map((s) => s.split(".").slice(-2).join(".")).join(", ") + c.d(" (some data will be unavailable)"));

    try {
      await getIdentity();
      say(c.g("✓ Google Health connection works."));
    } catch (e) {
      say(c.r("! ") + e.message);
    }

    registerInClaude();
    say(c.g("✓ Added \"google-health\" to Claude Desktop") + c.d(" (previous config backed up to claude_desktop_config.json.bak)"));
    say(c.b("\nDone! Quit Claude Desktop completely (⌘Q) and open it again.\n"));
  } finally {
    rl.close();
  }
}

const arg = process.argv.slice(2).find((a) => a.startsWith("--"));
try {
  if (arg === "--status") await status();
  else if (arg === "--logout") await logout();
  else await setup();
  process.exit(0);
} catch (e) {
  say(c.r("\n✗ " + e.message));
  process.exit(1);
}
