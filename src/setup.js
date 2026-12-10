#!/usr/bin/env node
// One-time setup wizard: connects your Google account, stores tokens in the
// macOS Keychain and registers the server in Claude Desktop.
//
//   ./fitbit setup    connect (or reconnect) your account
//   ./fitbit status   check the connection
//   ./fitbit logout   revoke access and delete stored tokens

import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

import { AUTH_URL, REDIRECT_PORT, REDIRECT_URI, REVOKE_URL, SCOPES, CLAUDE_CONFIG_PATH, CLAUDE_SERVER_KEY } from "./config.js";
import { loadSecrets, saveSecrets, deleteSecrets } from "./keychain.js";
import { exchangeCode } from "./auth.js";
import { getIdentity, getDevices } from "./api.js";

const SERVER_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "server.js");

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
    const reuse = (await rl.question(`Użyć zapisanego Client ID (${existing.clientId.slice(0, 12)}…)? [T/n] `)).trim().toLowerCase();
    if (reuse === "" || reuse === "t" || reuse === "y") return { clientId: existing.clientId, clientSecret: existing.clientSecret };
  }
  say(c.d("Możesz przeciągnąć tu pobrany plik JSON z Google Cloud albo wkleić Client ID."));
  const first = (await rl.question("Plik JSON lub Client ID: ")).trim();
  const fromFile = readCredentialsFile(first);
  if (fromFile) {
    say(c.g("✓ Wczytano dane z pliku."));
    return fromFile;
  }
  if (!first.endsWith(".apps.googleusercontent.com")) throw new Error("To nie wygląda na Client ID (powinien kończyć się na .apps.googleusercontent.com).");
  const clientSecret = (await rl.question("Client Secret: ")).trim();
  if (!clientSecret) throw new Error("Client Secret jest wymagany.");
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
        res.writeHead(400, { "Content-Type": "text/html" }).end(page("Nie udało się połączyć", `Powód: ${err || "nieprawidłowa odpowiedź"}. Wróć do Terminala.`));
        srv.close();
        reject(new Error(`Logowanie przerwane: ${err || "nieprawidłowa odpowiedź"}`));
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html" }).end(page("✅ Połączono z Fitbit", "Możesz zamknąć tę kartę i wrócić do Terminala."));
      srv.close();
      resolve(code);
    };
    // "localhost" may resolve to IPv4 or IPv6: listen on both loopbacks only.
    const servers = ["127.0.0.1", "::1"].map((host) => {
      const s = http.createServer(handler);
      s.on("error", (e) => {
        if (e.code === "EADDRINUSE") reject(new Error(`Port ${REDIRECT_PORT} jest zajęty. Zamknij inny program na tym porcie i spróbuj ponownie.`));
        // EADDRNOTAVAIL on ::1 just means no IPv6 loopback; IPv4 is enough.
      });
      s.listen(REDIRECT_PORT, host);
      return s;
    });
    const srv = { close: () => servers.forEach((s) => s.close()) };
    setTimeout(() => {
      srv.close();
      reject(new Error("Minęło 5 minut bez logowania. Uruchom ./fitbit setup ponownie."));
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
  cfg.mcpServers[CLAUDE_SERVER_KEY] = { command: process.execPath, args: [SERVER_PATH] };
  fs.writeFileSync(CLAUDE_CONFIG_PATH, JSON.stringify(cfg, null, 2) + "\n");
}

// ---------- commands ----------

async function status() {
  const s = await loadSecrets();
  if (!s?.refreshToken) {
    say(c.r("✗ Nie połączono.") + " Uruchom: ./fitbit setup");
    return;
  }
  try {
    const id = await getIdentity();
    say(c.g("✓ Połączono z Google Health") + c.d(` (od ${s.connectedAt?.slice(0, 10) || "?"}, user ${id.healthUserId || "?"})`));
    const dev = await getDevices().catch(() => null);
    for (const d of dev?.pairedDevices || []) say(c.d(`  • ${d.displayName || d.deviceType || d.name} ${d.batteryLevel ? `(bateria ${d.batteryLevel})` : ""}`));
  } catch (e) {
    say(c.r("✗ ") + e.message);
  }
  const cfg = fs.existsSync(CLAUDE_CONFIG_PATH) ? JSON.parse(fs.readFileSync(CLAUDE_CONFIG_PATH, "utf8")) : {};
  say(cfg.mcpServers?.[CLAUDE_SERVER_KEY] ? c.g("✓ Zarejestrowano w Claude Desktop") : c.r("✗ Brak w Claude Desktop") + " (uruchom ./fitbit setup)");
}

async function logout() {
  const s = await loadSecrets();
  if (s?.refreshToken) await fetch(`${REVOKE_URL}?token=${encodeURIComponent(s.refreshToken)}`, { method: "POST" }).catch(() => {});
  await deleteSecrets();
  say(c.g("✓ Dostęp cofnięty, tokeny usunięte z Pęku kluczy."));
}

async function setup() {
  say(c.b("\nFitbit MCP — jednorazowa konfiguracja\n"));
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const existing = await loadSecrets();
    const creds = await askCredentials(rl, existing);

    const state = crypto.randomBytes(16).toString("hex");
    const url = authUrl(creds.clientId, state);
    const codePromise = waitForCode(state);
    say("\nOtwieram przeglądarkę. Zaloguj się kontem Google, którego używasz w Fitbit,");
    say("i zaznacz " + c.b("wszystkie") + " zgody. Jeśli zobaczysz „Google nie zweryfikował tej aplikacji”,");
    say("kliknij " + c.b("Zaawansowane → Przejdź do … (niebezpieczne)") + " — to Twoja własna aplikacja.\n");
    say(c.d(`Jeśli przeglądarka się nie otworzyła, wejdź tu:\n${url}\n`));
    execFile("open", [url]);
    rl.close();

    const code = await codePromise;
    const tokens = await exchangeCode({ ...creds, code });
    const granted = tokens.scope?.split(" ") || [];
    const missing = SCOPES.filter((s) => !granted.includes(s));

    await saveSecrets({ ...creds, ...tokens, connectedAt: new Date().toISOString() });
    say(c.g("✓ Zalogowano. Tokeny zapisane bezpiecznie w Pęku kluczy (Keychain)."));
    if (missing.length) say(c.r("! Nie zaznaczono wszystkich zgód: ") + missing.map((s) => s.split(".").slice(-2).join(".")).join(", ") + c.d(" — część danych nie będzie dostępna."));

    try {
      await getIdentity();
      say(c.g("✓ Połączenie z Google Health działa."));
    } catch (e) {
      say(c.r("! ") + e.message);
    }

    registerInClaude();
    say(c.g("✓ Dodano „fitbit” do Claude Desktop") + c.d(` (kopia starej konfiguracji: claude_desktop_config.json.bak)`));
    say(c.b("\nGotowe! Zamknij Claude Desktop całkowicie (⌘Q) i otwórz ponownie.\n"));
  } finally {
    rl.close();
  }
}

const arg = process.argv[2];
try {
  if (arg === "--status") await status();
  else if (arg === "--logout") await logout();
  else await setup();
  process.exit(0);
} catch (e) {
  say(c.r("\n✗ " + e.message));
  process.exit(1);
}
