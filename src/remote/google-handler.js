// Browser-facing routes: consent page, Google sign-in and callback.
// Adapted from Cloudflare's remote-mcp-google-oauth demo (MIT).

import { Hono } from "hono";
import {
  addApprovedClient,
  bindStateToSession,
  createOAuthState,
  generateCSRFProtection,
  isClientApproved,
  OAuthError,
  renderApprovalDialog,
  sanitizeText,
  validateCSRFToken,
  validateOAuthState,
} from "./workers-oauth-utils.ts";
import { googleAuthorizeUrl, exchangeGoogleCode, googleUserInfo } from "./google.js";
import { SCOPES } from "../core/client.js";

const app = new Hono();

// Key for signing the consent cookies. COOKIE_ENCRYPTION_KEY is optional:
// without it a key is derived from the Google client secret.
async function cookieKey(env) {
  if (env.COOKIE_ENCRYPTION_KEY) return env.COOKIE_ENCRYPTION_KEY;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`google-health-mcp:cookies:${env.GOOGLE_CLIENT_SECRET}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const SERVER_INFO = {
  name: "Google Health MCP",
  description: "Read-only access to your Google Health data (Fitbit, Pixel Watch): sleep, HRV, resting heart rate, activity, heart-rate zones, SpO2, breathing rate and workouts. When you ask Claude a question, the matching data is fetched from Google and sent to Claude (Anthropic) to answer it. Nothing is stored except an encrypted sign-in token. By approving and signing in with Google you consent to this. Unofficial; not affiliated with Google. Not a medical device.",
};

const page = (title, body, status = 200) =>
  new Response(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>` +
      `<body style="font-family:-apple-system,system-ui,sans-serif;max-width:560px;margin:64px auto;padding:0 20px;line-height:1.5"><h2>${title}</h2>${body}</body>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );

function checkConfig(env) {
  const missing = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"].filter((k) => !env[k]);
  if (!env.OAUTH_KV) missing.push("OAUTH_KV (KV binding)");
  if (!missing.length) return null;
  return page(
    "Setup incomplete",
    `<p>Missing: <code>${missing.join(", ")}</code>.</p><p>In the Cloudflare dashboard open this Worker, then <b>Settings → Variables and Secrets</b>, add what is missing and reload this page.</p>`,
    500,
  );
}

function redirectToGoogle(request, env, stateToken, headers = {}) {
  return new Response(null, {
    status: 302,
    headers: { ...headers, location: googleAuthorizeUrl(env, { redirectUri: new URL("/callback", request.url).href, state: stateToken }) },
  });
}

// The last two setup steps, with this Worker's own addresses ready to copy.
app.get("/", (c) => {
  const url = (path) => `<p><code style="user-select:all">${new URL(path, c.req.url).href}</code></p>`;
  return (
    checkConfig(c.env) ??
    page(
      "Google Health MCP",
      `<p>Your server is running. Two steps left:</p><ol>` +
        `<li>Open your <a href="https://console.cloud.google.com/auth/clients">Google OAuth client</a> and add this under <b>Authorized redirect URIs</b>:${url("/callback")}</li>` +
        `<li>In Claude, open <b>Settings → Connectors → Add custom connector</b> and paste this URL:${url("/mcp")}</li></ol>` +
        `<p>A new redirect URI can take a few minutes to work. <a href="https://github.com/stasnowaczyk/google-health-mcp#troubleshooting">Troubleshooting</a></p>`,
    )
  );
});

app.get("/authorize", async (c) => {
  const bad = checkConfig(c.env);
  if (bad) return bad;
  let oauthReqInfo;
  try {
    oauthReqInfo = await c.env.OAUTH_PROVIDER.parseAuthRequest(c.req.raw);
  } catch (e) {
    // For example a connector added before this Worker was redeployed with an empty KV.
    return page("Cannot connect", `<p>${sanitizeText(e.message)}</p><p>Remove the connector in Claude, add it again and retry.</p>`, 400);
  }

  if (await isClientApproved(c.req.raw, oauthReqInfo.clientId, await cookieKey(c.env))) {
    const { stateToken } = await createOAuthState(oauthReqInfo, c.env.OAUTH_KV);
    const { setCookie } = await bindStateToSession(stateToken);
    return redirectToGoogle(c.req.raw, c.env, stateToken, { "Set-Cookie": setCookie });
  }

  const { token: csrfToken, setCookie } = generateCSRFProtection();
  return renderApprovalDialog(c.req.raw, {
    client: await c.env.OAUTH_PROVIDER.lookupClient(oauthReqInfo.clientId),
    csrfToken,
    server: SERVER_INFO,
    setCookie,
    state: { oauthReqInfo },
  });
});

app.post("/authorize", async (c) => {
  try {
    const formData = await c.req.raw.formData();
    validateCSRFToken(formData, c.req.raw);
    const encoded = formData.get("state");
    if (typeof encoded !== "string") return c.text("Missing state", 400);
    let state;
    try {
      state = JSON.parse(atob(encoded));
    } catch {
      return c.text("Invalid state", 400);
    }
    if (!state.oauthReqInfo?.clientId) return c.text("Invalid request", 400);

    const approvedCookie = await addApprovedClient(c.req.raw, state.oauthReqInfo.clientId, await cookieKey(c.env));
    const { stateToken } = await createOAuthState(state.oauthReqInfo, c.env.OAUTH_KV);
    const { setCookie } = await bindStateToSession(stateToken);
    const headers = new Headers();
    headers.append("Set-Cookie", approvedCookie);
    headers.append("Set-Cookie", setCookie);
    headers.set("location", googleAuthorizeUrl(c.env, { redirectUri: new URL("/callback", c.req.url).href, state: stateToken }));
    return new Response(null, { status: 302, headers });
  } catch (e) {
    if (e instanceof OAuthError) return e.toResponse();
    return c.text(`Internal error: ${e.message}`, 500);
  }
});

app.get("/callback", async (c) => {
  let oauthReqInfo, clearCookie;
  try {
    ({ oauthReqInfo, clearCookie } = await validateOAuthState(c.req.raw, c.env.OAUTH_KV));
  } catch (e) {
    if (e instanceof OAuthError) return e.toResponse();
    return c.text("Internal error", 500);
  }

  const err = c.req.query("error");
  if (err) return page("Sign-in cancelled", `<p>Google returned: <code>${sanitizeText(err)}</code>. Close this tab and try connecting again.</p>`, 400);
  const code = c.req.query("code");
  if (!code) return c.text("Missing code", 400);

  let tokens, user;
  try {
    tokens = await exchangeGoogleCode(c.env, { code, redirectUri: new URL("/callback", c.req.url).href });
    user = await googleUserInfo(tokens.access_token);
  } catch (e) {
    return page("Sign-in failed", `<p>${sanitizeText(e.message)}</p>`, 502);
  }

  const allowed = (c.env.ALLOWED_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (allowed.length && !allowed.includes(String(user.email).toLowerCase())) {
    return page("Access denied", `<p>The Google account <b>${sanitizeText(String(user.email))}</b> is not in <code>ALLOWED_EMAILS</code>.</p>`, 403);
  }
  if (!tokens.refresh_token) {
    return page("Sign-in incomplete", "<p>Google did not return a refresh token. Remove this app's access at <a href=\"https://myaccount.google.com/permissions\">myaccount.google.com/permissions</a> and connect again.</p>", 400);
  }
  const granted = (tokens.scope || "").split(" ");
  const missingScopes = SCOPES.filter((s) => !granted.includes(s));
  if (missingScopes.length === SCOPES.length) {
    return page("No permissions granted", "<p>Google did not get permission to share any health data. Go back to Claude, connect again and tick every box on the Google screen.</p>", 400);
  }

  const { redirectTo } = await c.env.OAUTH_PROVIDER.completeAuthorization({
    request: oauthReqInfo,
    userId: user.sub,
    scope: oauthReqInfo.scope,
    metadata: { label: user.email },
    // Encrypted by the OAuth provider; only decryptable with a token Claude holds.
    props: { userId: user.sub, email: user.email, refreshToken: tokens.refresh_token, missingScopes, timeZone: c.req.raw.cf?.timezone },
  });

  const headers = new Headers({ Location: redirectTo });
  if (clearCookie) headers.set("Set-Cookie", clearCookie);
  return new Response(null, { status: 302, headers });
});

export { app as GoogleHandler };
