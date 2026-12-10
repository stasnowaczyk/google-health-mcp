// OAuth 2.0 for the Google Health API: authorization-code flow during setup,
// then transparent access-token refresh for the MCP server.

import { TOKEN_URL, REDIRECT_URI } from "./config.js";
import { loadSecrets, saveSecrets } from "./keychain.js";
import { AuthError } from "../core/client.js";

export { AuthError };

export const REAUTH_HINT = `In Terminal, run: npx -y @stasnowaczyk/google-health-mcp setup`;
const NOT_SET_UP = `Google Health is not connected yet. ${REAUTH_HINT}.`;
const EXPIRED = `Google Health access expired or was revoked. ${REAUTH_HINT} to sign in again.`;

async function postForm(params) {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
}

export async function exchangeCode({ clientId, clientSecret, code }) {
  const r = await postForm({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: REDIRECT_URI,
    grant_type: "authorization_code",
  });
  if (!r.ok) {
    throw new AuthError(`Token exchange failed (${r.status}): ${r.body.error_description || r.body.error || "unknown error"}`);
  }
  if (!r.body.refresh_token) {
    throw new AuthError("Google did not return a refresh token. Run setup again (it forces the consent screen).");
  }
  return {
    accessToken: r.body.access_token,
    refreshToken: r.body.refresh_token,
    expiresAt: Date.now() + (r.body.expires_in ?? 3599) * 1000,
    scope: r.body.scope,
  };
}

let cached = null;
let refreshing = null;

async function refresh(secrets) {
  const r = await postForm({
    client_id: secrets.clientId,
    client_secret: secrets.clientSecret,
    refresh_token: secrets.refreshToken,
    grant_type: "refresh_token",
  });
  if (!r.ok) {
    if (r.body.error === "invalid_grant" || r.status === 400 || r.status === 401) throw new AuthError(EXPIRED);
    throw new Error(`Token refresh failed (${r.status}): ${r.body.error_description || r.body.error}`);
  }
  const updated = {
    ...secrets,
    accessToken: r.body.access_token,
    expiresAt: Date.now() + (r.body.expires_in ?? 3599) * 1000,
    // Google may rotate the refresh token; keep the new one if present.
    refreshToken: r.body.refresh_token || secrets.refreshToken,
    lastRefreshAt: new Date().toISOString(),
  };
  await saveSecrets(updated);
  return updated;
}

/** Returns a valid access token, refreshing it (once, shared) when it is about to expire. */
export async function getAccessToken({ forceRefresh = false } = {}) {
  if (!cached) cached = await loadSecrets();
  if (!cached?.refreshToken) throw new AuthError(NOT_SET_UP);

  const fresh = cached.accessToken && cached.expiresAt - Date.now() > 120_000;
  if (fresh && !forceRefresh) return cached.accessToken;

  if (!refreshing) {
    refreshing = refresh(cached)
      .then((s) => (cached = s))
      .finally(() => (refreshing = null));
  }
  return (await refreshing).accessToken;
}

/** Forget the in-memory tokens, e.g. after a new sign-in saved fresh ones to the Keychain. */
export function resetTokenCache() {
  cached = null;
}
