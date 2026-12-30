// Runs the real Worker locally and signs in the way Claude does. Google and npm are
// replaced by the stub below, so nothing leaves this machine.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createTestHarness } from "wrangler";
import { SCOPES } from "../src/core/client.js";

const CLIENT_CALLBACK = "https://client.example.com/callback";
const STATE_COOKIE = "__Host-CONSENTED_STATE";

const realFetch = globalThis.fetch;
let google;
let server;
let origin;

const json = (body, status = 200) => Response.json(body, { status });

async function fakeGoogle(url, init) {
  const request = new Request(url, init);
  const { hostname } = new URL(request.url);
  google.calls.push(hostname);
  if (hostname === "oauth2.googleapis.com") {
    const form = new URLSearchParams(await request.text());
    google.tokenRequests.push(Object.fromEntries(form));
    if (form.get("grant_type") === "refresh_token" && google.refresh.error) return json(google.refresh, 401);
    return json({ access_token: "fake-access", refresh_token: "fake-refresh", expires_in: 3600, scope: SCOPES.join(" "), ...google.token });
  }
  if (hostname === "openidconnect.googleapis.com") return json({ sub: "user-1", email: google.email });
  if (hostname === "health.googleapis.com") return json({});
  if (hostname === "registry.npmjs.org") return json({ version: "99.0.0" });
  return json({ error: `unexpected request to ${hostname}` }, 500);
}

before(async () => {
  server = createTestHarness({
    root: fileURLToPath(new URL("..", import.meta.url)),
    workers: [{
      configPath: "wrangler.jsonc",
      secrets: {
        GOOGLE_CLIENT_ID: "fake-client-id",
        GOOGLE_CLIENT_SECRET: "fake-client-secret",
        COOKIE_ENCRYPTION_KEY: "fake-cookie-key",
        ALLOWED_EMAILS: "Me@example.com, partner@example.com",
      },
    }],
  });
  origin = (await server.listen()).url.origin;
  // The harness sends the Worker's outgoing requests through this global.
  globalThis.fetch = (input, init) => {
    const target = new URL(input instanceof Request ? input.url : input);
    return target.origin === origin ? realFetch(input, init) : fakeGoogle(input, init);
  };
});

after(async () => {
  globalThis.fetch = realFetch;
  await server?.close();
});

beforeEach(() => {
  google = { email: "me@example.com", token: {}, refresh: {}, calls: [], tokenRequests: [] };
});

const request = (path, init = {}) => server.fetch(path, { redirect: "manual", ...init });

const cookies = (res) => res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
const hidden = (html, name) => html.match(new RegExp(`name="${name}" value="([^"]*)"`))[1];

/** Registers a client and opens the consent page. */
async function openConsent() {
  const registered = await request("/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_name: "Test client", redirect_uris: [CLIENT_CALLBACK], token_endpoint_auth_method: "none" }),
  });
  assert.equal(registered.status, 201);
  const { client_id } = await registered.json();
  const verifier = randomBytes(32).toString("base64url");
  const authorizeUrl = `/authorize?${new URLSearchParams({
    response_type: "code",
    client_id,
    redirect_uri: CLIENT_CALLBACK,
    state: "client-state",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    resource: `${origin}/mcp`,
  })}`;
  const page = await request(authorizeUrl);
  assert.equal(page.status, 200);
  const html = await page.text();
  return { client_id, verifier, authorizeUrl, html, cookie: cookies(page), state: hidden(html, "state"), csrf: hidden(html, "csrf_token") };
}

const approve = ({ state, csrf, cookie }) =>
  request("/authorize", { method: "POST", headers: { Cookie: cookie }, body: new URLSearchParams({ state, csrf_token: csrf }) });

/** Goes through consent and returns the redirect to Google. */
async function consent() {
  const page = await openConsent();
  const res = await approve(page);
  assert.equal(res.status, 302);
  return { ...page, cookie: cookies(res), google: new URL(res.headers.get("location")) };
}

const callback = ({ google: url, cookie }, params = { code: "google-code" }) =>
  request(`/callback?${new URLSearchParams({ state: url.searchParams.get("state"), ...params })}`, { headers: { Cookie: cookie }, cf: { timezone: "America/Chicago" } });

/** Signs in all the way and returns the client's access token. */
async function connect() {
  const signIn = await consent();
  const back = new URL((await callback(signIn)).headers.get("location"));
  const res = await request("/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: back.searchParams.get("code"),
      client_id: signIn.client_id,
      redirect_uri: CLIENT_CALLBACK,
      code_verifier: signIn.verifier,
      resource: `${origin}/mcp`,
    }),
  });
  assert.equal(res.status, 200);
  return (await res.json()).access_token;
}

const callTool = async (token, name) => (await mcp(token, "tools/call", { name, arguments: {} })).result;
const connectionStatus = async (token) => JSON.parse((await callTool(token, "health_connection_status")).content[0].text);

async function mcp(token, method, params) {
  const res = await request("/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...(token && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const text = await res.text();
  if (!res.ok) return { status: res.status };
  const data = res.headers.get("content-type").includes("event-stream") ? text.match(/^data: (.+)$/m)[1] : text;
  return { status: res.status, ...JSON.parse(data) };
}

test("the home page shows the two addresses setup needs", async () => {
  const res = await request("/");
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes(`${origin}/callback<`));
  assert.ok(html.includes(`${origin}/mcp<`));
});

test("the callback exchanges Google's code and returns to the client", async () => {
  const signIn = await consent();
  assert.equal(signIn.google.origin, "https://accounts.google.com");
  assert.equal(signIn.google.searchParams.get("redirect_uri"), `${origin}/callback`);

  const done = await callback(signIn);
  assert.equal(done.status, 302);
  const back = new URL(done.headers.get("location"));
  assert.equal(back.origin + back.pathname, CLIENT_CALLBACK);
  assert.equal(back.searchParams.get("state"), "client-state");
  assert.equal(google.tokenRequests[0].code, "google-code");
});

// Stays before every other tool call: the first one uses up this week's notice.
test("the first answer mentions a newer version and the next one does not", async () => {
  google.token = { refresh_token: "first-refresh" };
  const token = await connect();
  const { content } = await callTool(token, "health_sleep");
  assert.equal(content.length, 2);
  assert.match(content[1].text, /99\.0\.0 is available/);
  assert.equal((await callTool(token, "health_sleep")).content.length, 1);
});

test("signing in gives the client a token that works on /mcp", async () => {
  const token = await connect();
  const init = await mcp(token, "initialize", {
    protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" },
  });
  assert.equal(init.result.serverInfo.name, "google-health");

  const { result: { tools } } = await mcp(token, "tools/list", {});
  assert.ok(tools.some((t) => t.name === "health_sleep"));

  // A tool call has to refresh the Google token and reach the health API.
  const call = await callTool(token, "health_sleep");
  assert.ok(!call.isError, JSON.stringify(call));
  assert.equal(google.tokenRequests.at(-1).refresh_token, "fake-refresh");
  assert.ok(google.calls.some((host) => host === "health.googleapis.com"));
});

test("signing in again replaces the cached Google token", async () => {
  await callTool(await connect(), "health_sleep");
  google.token = { refresh_token: "newer-refresh" };
  await callTool(await connect(), "health_sleep");
  assert.equal(google.tokenRequests.at(-1).refresh_token, "newer-refresh");
});

test("only a revoked grant is reported as expired access", async () => {
  const failWith = async (error) => {
    google.token = { refresh_token: `refresh-${error}` };
    const token = await connect();
    google.refresh = { error };
    const { content: [{ text }] } = await callTool(token, "health_sleep");
    google.refresh = {};
    return text;
  };
  assert.match(await failWith("invalid_grant"), /expired or was revoked/);
  assert.match(await failWith("invalid_client"), /invalid_client/);
});

test("times follow the browser that signed in", async () => {
  const status = await connectionStatus(await connect());
  assert.equal(status.time_zone, "America/Chicago");
});

test("missing Google permissions show up in the connection status", async () => {
  google.token = { scope: SCOPES.slice(1).join(" ") };
  const status = await connectionStatus(await connect());
  assert.deepEqual(status.missing_permissions, [SCOPES[0]]);
  assert.match(status.fix, /tick every permission/);

  google.token = { scope: "openid email" };
  const none = await callback(await consent());
  assert.equal(none.status, 400);
  assert.match(await none.text(), /tick every box/);
});

test("an unknown client gets an explanation instead of a server error", async () => {
  const res = await request(`/authorize?${new URLSearchParams({ response_type: "code", client_id: "gone", redirect_uri: CLIENT_CALLBACK })}`);
  assert.equal(res.status, 400);
  assert.match(await res.text(), /add it again/);
});

test("an approved client skips the consent page next time", async () => {
  const signIn = await consent();
  const again = await request(signIn.authorizeUrl, { headers: { Cookie: signIn.cookie } });
  assert.equal(again.status, 302);
  assert.equal(new URL(again.headers.get("location")).origin, "https://accounts.google.com");
});

test("/mcp rejects requests without a valid token", async () => {
  assert.equal((await mcp(undefined, "tools/list", {})).status, 401);
  assert.equal((await mcp("made-up", "tools/list", {})).status, 401);
});

test("consent is refused without the matching CSRF token", async () => {
  const page = await openConsent();
  assert.equal((await approve({ ...page, csrf: "wrong" })).status, 400);
  assert.equal((await approve({ ...page, cookie: "" })).status, 400);
});

test("the callback is refused in a browser that did not start the sign-in", async () => {
  const signIn = await consent();
  const other = signIn.cookie.split("; ").filter((c) => !c.startsWith(STATE_COOKIE)).join("; ");
  assert.equal((await callback({ ...signIn, cookie: other })).status, 400);
  assert.equal((await callback(signIn, { state: "made-up", code: "google-code" })).status, 400);
  assert.deepEqual(google.calls, []);
});

test("Google accounts outside ALLOWED_EMAILS are refused", async () => {
  google.email = "stranger@example.com";
  const res = await callback(await consent());
  assert.equal(res.status, 403);
  assert.equal(res.headers.get("location"), null);
});

test("sign-in stops when Google reports an error or gives no refresh token", async () => {
  const cancelled = await callback(await consent(), { error: "access_denied" });
  assert.equal(cancelled.status, 400);
  assert.match(await cancelled.text(), /access_denied/);

  google.token = { refresh_token: undefined };
  const incomplete = await callback(await consent());
  assert.equal(incomplete.status, 400);
  assert.match(await incomplete.text(), /refresh token/);
});
