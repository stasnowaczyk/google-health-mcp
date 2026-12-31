// Google OAuth helpers for the Worker.

import { SCOPES, AuthError } from "../core/client.js";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const GOOGLE_SCOPES = ["openid", "email", ...SCOPES];

// Pasting into the Cloudflare form easily adds a space or a line break.
const credentials = (env) => ({ client_id: env.GOOGLE_CLIENT_ID?.trim(), client_secret: env.GOOGLE_CLIENT_SECRET?.trim() });

export function googleAuthorizeUrl(env, { redirectUri, state }) {
  const u = new URL(GOOGLE_AUTH_URL);
  u.search = new URLSearchParams({
    client_id: credentials(env).client_id,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    access_type: "offline",
    prompt: "select_account consent", // choose the account; always return a refresh token
    include_granted_scopes: "true",
    state,
  });
  return u.href;
}

async function postToken(params) {
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  const body = await res.json().catch(() => ({}));
  if (body.error === "invalid_client") {
    throw new Error(
      "Google does not accept this server's Client ID and secret (invalid_client). Get them from https://console.cloud.google.com/auth/clients (add a new secret if you no longer have the old one). " +
        "In the Cloudflare dashboard, open this Worker, go to Settings → Variables and Secrets, replace GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, then try again.",
    );
  }
  return { ok: res.ok, status: res.status, body };
}

export async function exchangeGoogleCode(env, { code, redirectUri }) {
  const r = await postToken({
    code,
    ...credentials(env),
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
  if (!r.ok) throw new Error(`Google token exchange failed (${r.status}): ${r.body.error_description || r.body.error}`);
  return r.body; // access_token, refresh_token, expires_in, scope, id_token
}

export async function refreshGoogleToken(env, refreshToken, reauthHint) {
  const r = await postToken({
    ...credentials(env),
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  if (!r.ok) {
    if (r.body.error === "invalid_grant") {
      throw new AuthError(`Google Health access expired or was revoked. ${reauthHint}.`);
    }
    throw new Error(`Google token refresh failed (${r.status}): ${r.body.error_description || r.body.error}`);
  }
  return { accessToken: r.body.access_token, expiresAt: Date.now() + (r.body.expires_in ?? 3599) * 1000 };
}

export async function googleUserInfo(accessToken) {
  const res = await fetch(GOOGLE_USERINFO_URL, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new Error(`Could not read Google account info (${res.status})`);
  return res.json(); // sub, email, email_verified
}
