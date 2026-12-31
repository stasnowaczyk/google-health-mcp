// Browser sign-in shared by the setup wizard and the one-click (.mcpb) install:
// opens Google's consent page and catches the redirect on a one-shot loopback server.

import crypto from "node:crypto";
import http from "node:http";
import { execFile } from "node:child_process";
import { AUTH_URL, REDIRECT_PORT, REDIRECT_URI } from "./config.js";
import { SCOPES } from "../core/client.js";
import { exchangeCode } from "./auth.js";

const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (title, msg) =>
  `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font-family:-apple-system,sans-serif;max-width:520px;margin:80px auto;text-align:center"><h2>${title}</h2><p>${escapeHtml(msg)}</p></body>`;

/** Opens a URL in the default macOS browser. */
export const openInBrowser = (url) => execFile("open", [url], () => {});

/**
 * Signs in and resolves to the tokens. The browser tab reports success only once
 * Google has actually issued them.
 */
export function signIn(creds, { doneMessage, open = openInBrowser }) {
  const state = crypto.randomBytes(16).toString("hex");
  return new Promise((resolve, reject) => {
    const finish = (settle, value) => {
      clearTimeout(timer);
      servers.forEach((s) => s.close());
      settle(value);
    };
    const handler = async (req, res) => {
      const url = new URL(req.url, REDIRECT_URI);
      if (url.pathname !== "/oauth/callback") {
        res.writeHead(404).end();
        return;
      }
      try {
        const code = url.searchParams.get("code");
        const error = url.searchParams.get("error") || (!code || url.searchParams.get("state") !== state ? "invalid response" : null);
        if (error) throw new Error(`Sign-in aborted: ${error}`);
        const tokens = await exchangeCode({ ...creds, code });
        res.writeHead(200, { "Content-Type": "text/html" }).end(page("✅ Signed in to Google", doneMessage), () => finish(resolve, tokens));
      } catch (e) {
        res.writeHead(400, { "Content-Type": "text/html" }).end(page("Could not connect", `${e.message}. Close this tab and try again.`), () => finish(reject, e));
      }
    };
    const timer = setTimeout(() => finish(reject, new Error("No sign-in within 5 minutes")), 5 * 60_000).unref();
    // "localhost" may resolve to IPv4 or IPv6: listen on both loopbacks only.
    const servers = ["127.0.0.1", "::1"].map((host) => {
      const s = http.createServer(handler);
      s.on("error", (e) => {
        // EADDRNOTAVAIL on ::1 just means no IPv6 loopback; IPv4 is enough.
        if (e.code === "EADDRINUSE") finish(reject, new Error(`Port ${REDIRECT_PORT} is in use. Close the program using it`));
      });
      return s.listen(REDIRECT_PORT, host);
    });
    open(authUrl(creds.clientId, state));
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
    prompt: "select_account consent",
    include_granted_scopes: "true",
    state,
  });
  return u.href;
}
