// Consent page and sign-in state for the browser half of the OAuth flow.
// Adapted from https://github.com/cloudflare/ai (demos/remote-mcp-google-oauth).
// Original work: Copyright (c) 2025 Cloudflare, Inc. Licensed under the MIT License:
//
// Permission is hereby granted, free of charge, to any person obtaining a copy of this software
// and associated documentation files (the "Software"), to deal in the Software without restriction,
// including without limitation the rights to use, copy, modify, merge, publish, distribute,
// sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all copies or
// substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
// BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
// NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
// DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

const CSRF_COOKIE = "__Host-CSRF_TOKEN";
const STATE_COOKIE = "__Host-CONSENTED_STATE";
const APPROVED_COOKIE = "__Host-APPROVED_CLIENTS";
const TEN_MINUTES = 600;
const THIRTY_DAYS = 30 * 24 * 3600;

/** A sign-in request that cannot be trusted or has expired; the message is shown to the user. */
export class SignInError extends Error {}

const cookie = (name, value, maxAge) => `${name}=${value}; HttpOnly; Secure; Path=/; SameSite=Lax; Max-Age=${maxAge}`;

function readCookie(request, name) {
  const cookies = (request.headers.get("Cookie") || "").split(";").map((c) => c.trim());
  return cookies.find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);
}

const toHex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
export const sha256 = async (text) => toHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));

export const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const page = (title, body, { status = 200, headers = {} } = {}) =>
  new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>` +
      `<body style="font-family:-apple-system,system-ui,sans-serif;max-width:560px;margin:64px auto;padding:0 20px;line-height:1.5"><h2>${title}</h2>${body}</body></html>`,
    {
      status,
      headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "frame-ancestors 'none'", "X-Frame-Options": "DENY", ...headers },
    },
  );

// ---------- consent page ----------

/** Asks the user to approve an MCP client, showing where it will send them back to. */
export function consentPage(client, oauthRequest) {
  const csrf = crypto.randomUUID();
  const name = escapeHtml(client?.clientName || "An unknown app");
  return page(
    "Google Health MCP",
    `<p><b>${name}</b> wants read-only access to your Google Health data (Fitbit, Pixel Watch).</p>` +
      `<p>When you ask a question, the matching data is fetched from Google and sent to ${name} to answer it. Nothing is stored except an encrypted sign-in token. By approving and signing in with Google you consent to this.</p>` +
      `<p>After signing in you return to <code>${escapeHtml(new URL(oauthRequest.redirectUri).origin)}</code>. Only approve if you started this yourself.</p>` +
      `<form method="post" action="/authorize">` +
      `<input type="hidden" name="state" value="${btoa(JSON.stringify(oauthRequest))}"><input type="hidden" name="csrf_token" value="${csrf}">` +
      `<button style="font:inherit;padding:12px 28px;border:0;border-radius:8px;background:#1a73e8;color:#fff;cursor:pointer">Approve</button></form>` +
      `<p style="color:#666;font-size:14px">Unofficial; not affiliated with Google. Not a medical device.</p>`,
    { headers: { "Set-Cookie": cookie(CSRF_COOKIE, csrf, TEN_MINUTES) } },
  );
}

/** The approved OAuth request, once the form proves it came from our own consent page. */
export async function readConsentForm(request) {
  const form = await request.formData();
  const token = form.get("csrf_token");
  if (!token || token !== readCookie(request, CSRF_COOKIE)) throw new SignInError("This approval page has expired.");
  try {
    return JSON.parse(atob(form.get("state")));
  } catch {
    throw new SignInError("The approval form is damaged.");
  }
}

// ---------- approved clients, remembered in a signed cookie ----------

const hmacKey = (secret) => crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { hash: "SHA-256", name: "HMAC" }, false, ["sign", "verify"]);

async function approvedClients(request, secret) {
  const [signature, payload] = (readCookie(request, APPROVED_COOKIE) || "").split(".");
  if (!signature || !payload) return [];
  try {
    const bytes = Uint8Array.from(signature.match(/../g), (byte) => parseInt(byte, 16));
    const list = atob(payload);
    const valid = await crypto.subtle.verify("HMAC", await hmacKey(secret), bytes, new TextEncoder().encode(list));
    return valid ? JSON.parse(list) : [];
  } catch {
    return [];
  }
}

export const isApproved = async (request, clientId, secret) => (await approvedClients(request, secret)).includes(clientId);

/** Set-Cookie value that remembers this client as approved. */
export async function rememberApproval(request, clientId, secret) {
  const list = JSON.stringify([...new Set([...(await approvedClients(request, secret)), clientId])]);
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(secret), new TextEncoder().encode(list));
  return cookie(APPROVED_COOKIE, `${toHex(signature)}.${btoa(list)}`, THIRTY_DAYS);
}

// ---------- state that travels through Google and back ----------

/**
 * Stores the OAuth request and ties it to this browser: the cookie holds a hash of the
 * state, so a state leaked through a URL cannot be completed anywhere else.
 */
export async function saveState(kv, oauthRequest) {
  const state = crypto.randomUUID();
  await kv.put(`oauth:state:${state}`, JSON.stringify(oauthRequest), { expirationTtl: TEN_MINUTES });
  return { state, setCookie: cookie(STATE_COOKIE, await sha256(state), TEN_MINUTES) };
}

/** The OAuth request behind Google's callback. Works once, and only in the browser that started it. */
export async function takeState(kv, request) {
  const state = new URL(request.url).searchParams.get("state");
  const stored = state && (await kv.get(`oauth:state:${state}`));
  if (!stored) throw new SignInError("This sign-in has expired or was already used.");
  if (readCookie(request, STATE_COOKIE) !== (await sha256(state))) throw new SignInError("This sign-in was started in another browser.");
  await kv.delete(`oauth:state:${state}`);
  return { oauthRequest: JSON.parse(stored), clearCookie: cookie(STATE_COOKIE, "", 0) };
}
