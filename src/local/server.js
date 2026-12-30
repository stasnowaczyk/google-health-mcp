#!/usr/bin/env node
// Local MCP server (stdio) for Claude Desktop: tokens come from the macOS Keychain.
//
// Two ways to get connected:
//  - the setup wizard (`npx -y @stasnowaczyk/google-health-mcp setup`), or
//  - the one-click Claude Desktop extension (.mcpb), which passes the OAuth client
//    as GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET; the first tool call then opens the
//    Google sign-in page in the browser.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import { createClient } from "../core/client.js";
import { registerTools } from "../core/tools.js";
import { getAccessToken, resetTokenCache, AuthError, REAUTH_HINT } from "./auth.js";
import { loadSecrets, saveSecrets } from "./keychain.js";
import { signIn } from "./oauth.js";
import { TIME_ZONE } from "./config.js";

const envCreds =
  process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    ? { clientId: process.env.GOOGLE_CLIENT_ID.trim(), clientSecret: process.env.GOOGLE_CLIENT_SECRET.trim() }
    : null;

// Extension users have no terminal, so removing the app's access is how they get a new consent screen.
const reauthHint = envCreds
  ? "Remove this app at https://myaccount.google.com/permissions, ask Claude again to reopen the Google sign-in"
  : REAUTH_HINT;

let pending = false; // a sign-in is open, so repeated calls do not open several tabs
let lastError = null; // why the previous attempt failed

/** Opens the Google sign-in page and returns what to tell the user. */
function startSignIn() {
  const failed = lastError ? `The last sign-in failed: ${lastError}. ` : "";
  if (!pending) {
    pending = true;
    lastError = null;
    signIn(envCreds, { doneMessage: "You can close this tab and go back to Claude." })
      .then((tokens) => saveSecrets({ ...envCreds, ...tokens, connectedAt: new Date().toISOString() }))
      .then(resetTokenCache)
      .catch((e) => (lastError = e.message))
      .finally(() => (pending = false));
  }
  return `${failed}A Google sign-in page is open in your browser. Sign in with the account you use for Fitbit, tick every permission, then ask again.`;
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

const server = new McpServer({ name: "google-health", version: "1.5.1" }); // x-release-please-version
registerTools(server, {
  client: createClient({ getAccessToken: accessToken, reauthHint }),
  z,
  timeZone: TIME_ZONE,
  connectionInfo: async () => {
    const s = await loadSecrets();
    if (s?.refreshToken) return { mode: envCreds ? "claude-desktop-extension" : "local", connected_at: s.connectedAt };
    if (envCreds) return { mode: "claude-desktop-extension", fix: startSignIn() };
    return { mode: "local", fix: REAUTH_HINT };
  },
});

await server.connect(new StdioServerTransport());
