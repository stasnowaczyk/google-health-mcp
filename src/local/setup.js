#!/usr/bin/env node
// One-time setup wizard: connects your Google account, stores tokens in the
// macOS Keychain and registers the server in Claude Desktop.
//
//   ./health setup    connect (or reconnect) your account
//   ./health status   check the connection
//   ./health logout   revoke access and delete stored tokens

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { fileURLToPath } from "node:url";

import { REVOKE_URL, SCOPES, CLAUDE_CONFIG_PATH, CLAUDE_SERVER_KEY } from "./config.js";
import { openInBrowser, signIn } from "./oauth.js";
import { loadSecrets, saveSecrets, deleteSecrets } from "./keychain.js";
import { createClient } from "../core/client.js";
import { getAccessToken, REAUTH_HINT } from "./auth.js";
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
  if (process.platform !== "darwin") {
    throw new Error("Local setup needs macOS (it uses the Keychain). On Windows, Linux or a phone, use the remote version: https://github.com/stasnowaczyk/google-health-mcp#readme");
  }
  say(c.b("\nGoogle Health MCP: one-time setup\n"));
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const existing = await loadSecrets();
    const fileArg = process.argv.slice(2).find((a) => a.endsWith(".json"));
    const fromFile = fileArg && readCredentialsFile(fileArg);
    if (fileArg && !fromFile) say(c.r(`! No Client ID and Client Secret found in ${fileArg}.`));
    const creds = fromFile || (await askCredentials(rl, existing));
    rl.close();

    say("\nOpening your browser. Sign in with the Google account you use for Fitbit and tick " + c.b("every") + " permission.");
    say("If you see \"Google hasn't verified this app\", click " + c.b("Advanced → Go to … (unsafe)") + ": it is your own app.\n");
    const tokens = await signIn(creds, {
      doneMessage: "You can close this tab and go back to Terminal.",
      open: (url) => {
        say(c.d(`If the browser did not open, go to:\n${url}\n`));
        openInBrowser(url);
      },
    });
    const granted = tokens.scope?.split(" ") || [];
    const missing = SCOPES.filter((s) => !granted.includes(s));

    await saveSecrets({ ...creds, ...tokens, connectedAt: new Date().toISOString() });
    say(c.g("✓ Signed in. Tokens stored securely in the macOS Keychain."));
    if (missing.length) say(c.r("! Not every permission was granted: ") + missing.map((s) => s.split(".").slice(-2).join(".")).join(", ") + c.d(" (some data will be unavailable)"));

    // Signing in can succeed while the health data stays out of reach (another Google account, API not enabled).
    await getIdentity().catch((e) => {
      throw new Error(`Setup is not finished. ${e.message}\nThen run setup again.`);
    });
    say(c.g("✓ Google Health connection works."));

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
