// Browser sign-in shared by the setup wizard and the one-click (.mcpb) install:
// a one-shot loopback server catches Google's redirect with the auth code.

import http from "node:http";
import { AUTH_URL, REDIRECT_PORT, REDIRECT_URI, SCOPES } from "./config.js";

export function waitForCode(state, { doneMessage = "You can close this tab and go back to Terminal." } = {}) {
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
        res.writeHead(400, { "Content-Type": "text/html" }).end(page("Could not connect", `Reason: ${err || "invalid response"}. Close this tab and try again.`));
        srv.close();
        reject(new Error(`Sign-in aborted: ${err || "invalid response"}`));
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html" }).end(page("✅ Google Health connected", doneMessage));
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

export function authUrl(clientId, state) {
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

