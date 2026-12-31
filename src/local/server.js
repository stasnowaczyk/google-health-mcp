#!/usr/bin/env node
// Local MCP server (stdio) for Claude Desktop: tokens come from the macOS Keychain.
//
// Two ways to get connected:
//  - the setup wizard (`npx -y @stasnowaczyk/google-health-mcp setup`), or
//  - the one-click Claude Desktop extension (.mcpb), which passes the OAuth client
//    as GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET; the first tool call then opens the
//    Google sign-in page in the browser.

import fs from "node:fs/promises";
import path from "node:path";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { AuthError, createClient } from "../core/client.js";
import { registerTools } from "../core/tools.js";
import { createUpdateNotice } from "../core/update.js";
import { getAccessToken, resetTokenCache, REAUTH_HINT } from "./auth.js";
import { loadSecrets, saveSecrets } from "./keychain.js";
import { openInBrowser, signIn } from "./oauth.js";
import { TIME_ZONE, UPDATE_QUIET_PATH } from "./config.js";

const envCreds =
  process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    ? { clientId: process.env.GOOGLE_CLIENT_ID.trim(), clientSecret: process.env.GOOGLE_CLIENT_SECRET.trim() }
    : null;

// Extension users have no terminal, so removing the app's access is how they get a new consent screen.
const reauthHint = envCreds
  ? "Remove this app at https://myaccount.google.com/permissions, ask Claude again to reopen the Google sign-in"
  : REAUTH_HINT;

let pending = false; // a sign-in is open, so repeated calls do not open several tabs
let signInUrl; // of the open sign-in, for someone who closed the tab
let lastError = null; // why the previous attempt failed

/** Opens the Google sign-in page and returns what to tell the user. */
function startSignIn() {
  const failed = lastError ? `The last sign-in failed: ${lastError}. ` : "";
  if (!pending) {
    pending = true;
    lastError = null;
    signIn(envCreds, {
      doneMessage: "You can close this tab and go back to Claude.",
      open: (url) => {
        signInUrl = url;
        openInBrowser(url);
      },
    })
      .then((tokens) => saveSecrets({ ...envCreds, ...tokens, connectedAt: new Date().toISOString() }))
      .then(resetTokenCache)
      .catch((e) => (lastError = e.message))
      .finally(() => (pending = false));
  }
  return `${failed}A Google sign-in page is open in your browser. Sign in with the account you use for Fitbit, tick every permission, then ask again. If the page is closed, open it with this link: ${signInUrl}`;
}

// With extension credentials, a missing or expired connection starts the browser sign-in.
async function accessToken(opts) {
  try {
    return await getAccessToken(opts);
  } catch (e) {
    if (!(e instanceof AuthError) || !envCreds) throw e;
    resetTokenCache();
    throw new AuthError(startSignIn());
  }
}

const serverInfo = { name: "google-health", version: "1.6.0" }; // x-release-please-version
const updateNotice = createUpdateNotice({
  version: serverInfo.version,
  store: {
    isQuiet: async () => Date.now() < Number(await fs.readFile(UPDATE_QUIET_PATH, "utf8").catch(() => 0)),
    setQuiet: async (seconds) => {
      await fs.mkdir(path.dirname(UPDATE_QUIET_PATH), { recursive: true });
      await fs.writeFile(UPDATE_QUIET_PATH, String(Date.now() + seconds * 1000));
    },
  },
});

const server = new McpServer(serverInfo);
registerTools(server, {
  client: createClient({ getAccessToken: accessToken, reauthHint }),
  timeZone: TIME_ZONE,
  updateNotice,
  connectionInfo: async () => {
    const s = await loadSecrets();
    if (s?.refreshToken) return { mode: envCreds ? "claude-desktop-extension" : "local", connected_at: s.connectedAt };
    if (envCreds) return { mode: "claude-desktop-extension", fix: startSignIn() };
    return { mode: "local", fix: REAUTH_HINT };
  },
});

await server.connect(new StdioServerTransport());
