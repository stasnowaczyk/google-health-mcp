// The browser half of a local sign-in, with Google's token endpoint stubbed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { signIn } from "../src/local/oauth.js";

const realFetch = globalThis.fetch;

/** Signs in with a "browser" that is redirected straight back, and returns what each side saw. */
async function run(t, tokenResponse, { state } = {}) {
  t.mock.method(globalThis, "fetch", async () => tokenResponse);
  let tab;
  const result = signIn({ clientId: "id", clientSecret: "secret" }, {
    doneMessage: "Go back to Claude.",
    open: (url) => {
      const google = new URL(url).searchParams;
      const query = new URLSearchParams({ code: "code", state: state ?? google.get("state") });
      tab = new Promise((r) => setTimeout(r, 50)).then(() => realFetch(`${google.get("redirect_uri")}?${query}`));
    },
  });
  const [tokens] = await Promise.allSettled([result]);
  const page = await tab;
  return { tokens, status: page.status, html: await page.text() };
}

test("the browser tab reports success once Google has issued tokens", async (t) => {
  const r = await run(t, Response.json({ access_token: "a", refresh_token: "r", expires_in: 3600 }));
  assert.equal(r.tokens.value.refreshToken, "r");
  assert.equal(r.status, 200);
  assert.match(r.html, /Signed in to Google/);
});

test("a wrong client secret is shown in the browser tab, not reported as success", async (t) => {
  const r = await run(t, Response.json({ error: "invalid_client", error_description: "Unauthorized" }, { status: 401 }));
  assert.match(r.tokens.reason.message, /Unauthorized/);
  assert.equal(r.status, 400);
  assert.match(r.html, /Unauthorized/);
});

test("a redirect with the wrong state is refused", async (t) => {
  const r = await run(t, Response.json({ access_token: "a", refresh_token: "r" }), { state: "forged" });
  assert.match(r.tokens.reason.message, /aborted/);
  assert.equal(r.status, 400);
});
