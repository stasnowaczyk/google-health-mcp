// Browser-facing routes: home page, consent, Google sign-in and callback.

import { Hono } from "hono";
import { consentPage, escapeHtml, isApproved, page, readConsentForm, rememberApproval, saveState, sha256, SignInError, takeState } from "./consent.js";
import { googleAuthorizeUrl, exchangeGoogleCode, googleUserInfo } from "./google.js";
import { createClient, SCOPES, SetupError } from "../core/client.js";

const app = new Hono();

const callbackUrl = (c) => new URL("/callback", c.req.url).href;
const errorPage = (title, body, status = 400) => page(title, body, { status });

const REPO = "https://github.com/stasnowaczyk/google-health-mcp";
const HELP = `<p>Something not working? Try the <a href="${REPO}#troubleshooting">common fixes</a> or <a href="${REPO}/issues/new?template=bug_report.yml">tell us what happened</a>.</p>`;

// Key for signing the approval cookie. COOKIE_ENCRYPTION_KEY is optional:
// without it a key is derived from the Google client secret.
const cookieKey = (env) => env.COOKIE_ENCRYPTION_KEY || sha256(`google-health-mcp:cookies:${env.GOOGLE_CLIENT_SECRET}`);

function missingConfig(env) {
  const missing = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"].filter((k) => !env[k]);
  if (!env.OAUTH_KV) missing.push("OAUTH_KV (KV binding)");
  if (!missing.length) return null;
  return errorPage(
    "Setup incomplete",
    `<p>Missing: <code>${missing.join(", ")}</code>.</p><p>In the Cloudflare dashboard open this Worker, then <b>Settings → Variables and Secrets</b>, add what is missing and reload this page.</p>${HELP}`,
    500,
  );
}

/** Sends an approved request on to Google. */
async function redirectToGoogle(c, oauthRequest, cookies = []) {
  const { state, setCookie } = await saveState(c.env.OAUTH_KV, oauthRequest);
  const headers = new Headers({ Location: googleAuthorizeUrl(c.env, { redirectUri: callbackUrl(c), state }) });
  for (const value of [...cookies, setCookie]) headers.append("Set-Cookie", value);
  return new Response(null, { status: 302, headers });
}

app.onError((e) => {
  if (e instanceof SignInError) return errorPage("Sign-in stopped", `<p>${escapeHtml(e.message)} Go back to Claude and connect again.</p>`);
  console.error(e);
  return errorPage("Something went wrong", "<p>Go back to Claude and connect again. If it keeps happening, check this Worker's logs in the Cloudflare dashboard.</p>", 500);
});

// The last two setup steps, with this Worker's own addresses ready to copy.
app.get("/", (c) => {
  const url = (path) => `<p><code style="user-select:all">${new URL(path, c.req.url).href}</code></p>`;
  return (
    missingConfig(c.env) ??
    page(
      "Google Health MCP",
      `<p>Your server is running. Two steps left:</p><ol>` +
        `<li>Open your <a href="https://console.cloud.google.com/auth/clients">Google OAuth client</a>, add this under <b>Authorized redirect URIs</b> and click <b>Save</b>:${url("/callback")}</li>` +
        `<li>In Claude, open <a href="https://claude.ai/customize/connectors">Connectors</a>, choose <b>Add → Add custom connector</b> and paste this URL:${url("/mcp")}</li></ol>` +
        `<p>A new redirect URI can take a few minutes to work.</p>${HELP}`,
    )
  );
});

app.get("/authorize", async (c) => {
  const incomplete = missingConfig(c.env);
  if (incomplete) return incomplete;
  let oauthRequest;
  try {
    oauthRequest = await c.env.OAUTH_PROVIDER.parseAuthRequest(c.req.raw);
  } catch (e) {
    // For example a connector added before this Worker was redeployed with an empty KV.
    return errorPage("Cannot connect", `<p>${escapeHtml(e.message)}</p><p>Remove the connector in Claude, add it again and retry.</p>`);
  }
  const { clientId } = oauthRequest;
  if (await isApproved(c.req.raw, clientId, await cookieKey(c.env))) return redirectToGoogle(c, oauthRequest);
  return consentPage(await c.env.OAUTH_PROVIDER.lookupClient(clientId), oauthRequest);
});

app.post("/authorize", async (c) => {
  const oauthRequest = await readConsentForm(c.req.raw);
  return redirectToGoogle(c, oauthRequest, [await rememberApproval(c.req.raw, oauthRequest.clientId, await cookieKey(c.env))]);
});

app.get("/callback", async (c) => {
  const { oauthRequest, clearCookie } = await takeState(c.env.OAUTH_KV, c.req.raw);
  const { code, error } = c.req.query();
  if (error || !code) {
    return errorPage("Sign-in cancelled", `<p>Google returned: <code>${escapeHtml(error || "no code")}</code>. Close this tab and try connecting again.</p>`);
  }

  let tokens, user;
  try {
    tokens = await exchangeGoogleCode(c.env, { code, redirectUri: callbackUrl(c) });
    user = await googleUserInfo(tokens.access_token);
  } catch (e) {
    return errorPage("Sign-in failed", `<p>${escapeHtml(e.message)}</p>`, 502);
  }

  const allowed = (c.env.ALLOWED_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (allowed.length && !allowed.includes(String(user.email).toLowerCase())) {
    return errorPage("Access denied", `<p>The Google account <b>${escapeHtml(user.email)}</b> is not in <code>ALLOWED_EMAILS</code>.</p>`, 403);
  }
  if (!tokens.refresh_token) {
    return errorPage("Sign-in incomplete", "<p>Google did not return a refresh token. Remove this app's access at <a href=\"https://myaccount.google.com/permissions\">myaccount.google.com/permissions</a> and connect again.</p>");
  }
  const granted = (tokens.scope || "").split(" ");
  const missingScopes = SCOPES.filter((s) => !granted.includes(s));
  if (missingScopes.length === SCOPES.length) {
    return errorPage("No permissions granted", "<p>Google did not get permission to share any health data. Go back to Claude, connect again and tick every box on the Google screen.</p>");
  }

  // Sign-in can succeed while the health data stays out of reach. Say so now, not at the first question.
  const { getIdentity } = createClient({ getAccessToken: async () => tokens.access_token, reauthHint: "Connect again" });
  const problem = await getIdentity().then(() => null, (e) => (e instanceof SetupError ? e.message : null));
  if (problem) return errorPage("One more step", `<p>${escapeHtml(problem)}</p><p>Then go back to Claude and connect again.</p>`);

  const { redirectTo } = await c.env.OAUTH_PROVIDER.completeAuthorization({
    request: oauthRequest,
    userId: user.sub,
    scope: oauthRequest.scope,
    metadata: { label: user.email },
    // Encrypted by the OAuth provider; only decryptable with a token Claude holds.
    props: { email: user.email, refreshToken: tokens.refresh_token, missingScopes, timeZone: c.req.raw.cf?.timezone },
  });
  return new Response(null, { status: 302, headers: { Location: redirectTo, "Set-Cookie": clearCookie } });
});

export { app as GoogleHandler };
