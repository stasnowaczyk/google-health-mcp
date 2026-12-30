import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError, AuthError, createClient } from "../src/core/client.js";

/** Client whose API serves the given pages in order; page tokens are page indexes. */
function pagedClient(t, pages) {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    const i = Number(url.searchParams.get("pageToken") ?? 0);
    requests.push(url);
    return Response.json({ dataPoints: pages[i], nextPageToken: i + 1 < pages.length ? String(i + 1) : undefined });
  });
  const client = createClient({ getAccessToken: async () => "test-token", reauthHint: "Sign in again" });
  return { requests, list: (opts) => client.listPoints("steps", "interval", "2026-12-01", "2026-12-02", opts) };
}

test("listPoints reads every page, including empty ones in between", async (t) => {
  const { list } = pagedClient(t, [[1, 2], [], [3]]);
  const points = await list();
  assert.deepEqual([...points], [1, 2, 3]);
  assert.equal(points.truncated, false);
});

test("listPoints marks the result when the page limit cuts it short", async (t) => {
  const { list } = pagedClient(t, [[1], [2], [3]]);
  const points = await list({ maxPages: 2 });
  assert.deepEqual([...points], [1, 2]);
  assert.equal(points.truncated, true);
});

test("listPoints stops once it has enough items", async (t) => {
  const { list, requests } = pagedClient(t, [[1, 2], [3, 4], [5]]);
  const points = await list({ maxItems: 3 });
  assert.equal(requests.length, 2);
  assert.equal(points.truncated, true);
});

test("listPoints uses the endpoint each data type supports", async (t) => {
  const urls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    urls.push(url);
    return Response.json({});
  });
  const client = createClient({ getAccessToken: async () => "test-token", reauthHint: "Sign in again" });
  for (const type of ["steps", "electrocardiogram", "irregular-rhythm-notification", "mindfulness-session"]) {
    await client.listPoints(type, "session", "2026-12-01", "2026-12-02");
  }
  assert.deepEqual(urls.map((u) => u.pathname), [
    "/v4/users/me/dataTypes/steps/dataPoints:reconcile",
    "/v4/users/me/dataTypes/electrocardiogram/dataPoints",
    "/v4/users/me/dataTypes/irregular-rhythm-notification/dataPoints",
    "/v4beta/users/me/dataTypes/mindfulness-session/dataPoints:reconcile",
  ]);
  assert.match(urls[1].searchParams.get("filter"), /^electrocardiogram\.interval\.start_time >= "2026-12-01T00:00:00[+-]\d\d:\d\d"$/);
});

test("ECG recordings after the requested range are left out", async (t) => {
  const ecg = (startTime) => ({ electrocardiogram: { interval: { startTime } } });
  t.mock.method(globalThis, "fetch", async () => Response.json({ dataPoints: [ecg("2026-12-05T12:00:00Z"), ecg("2026-12-02T12:00:00Z")] }));
  const client = createClient({ getAccessToken: async () => "test-token", reauthHint: "Sign in again" });
  const points = await client.listPoints("electrocardiogram", "session", "2026-12-01", "2026-12-02");
  assert.deepEqual([...points], [ecg("2026-12-02T12:00:00Z")]);
});

/** Client with scripted HTTP responses and an observable token refresh. */
function retryClient(t, statuses) {
  const refreshes = [];
  const delays = [];
  let token = "initial-token";
  t.mock.method(globalThis, "setTimeout", (fn, delay) => {
    delays.push(delay);
    queueMicrotask(fn);
  });
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    const index = refreshes.length - 1;
    assert.ok(index < statuses.length, "Unexpected extra request");
    assert.equal(options.headers.Authorization, `Bearer ${token}`);
    const status = statuses[index];
    return Response.json(status === 200 ? { ok: true } : { error: { message: "Test error" } }, { status });
  });
  const client = createClient({
    getAccessToken: async ({ forceRefresh }) => {
      refreshes.push(forceRefresh);
      if (forceRefresh) token = "refreshed-token";
      return token;
    },
    reauthHint: "Sign in again",
  });
  return { client, refreshes, delays };
}

test("refreshes a rejected access token after a transient API error", async (t) => {
  const { client, refreshes, delays } = retryClient(t, [503, 401, 200]);
  assert.deepEqual(await client.getIdentity(), { ok: true });
  assert.deepEqual(refreshes, [false, false, true]);
  assert.deepEqual(delays, [500]);
});

test("refreshes once even after using all transient retries", async (t) => {
  const { client, refreshes, delays } = retryClient(t, [429, 503, 503, 401, 200]);
  assert.deepEqual(await client.getIdentity(), { ok: true });
  assert.deepEqual(refreshes, [false, false, false, false, true]);
  assert.deepEqual(delays, [500, 1000, 2000]);
});

test("a disabled Google Health API is not reported as a missing permission", async (t) => {
  const error = { status: "PERMISSION_DENIED", message: "disabled", details: [{ reason: "SERVICE_DISABLED" }] };
  t.mock.method(globalThis, "fetch", async () => Response.json({ error }, { status: 403 }));
  const client = createClient({ getAccessToken: async () => "test-token", reauthHint: "Sign in again" });
  await assert.rejects(client.getIdentity(), /not enabled in your Google Cloud project/);
});

test("does not refresh a second time after another 401", async (t) => {
  const { client, refreshes, delays } = retryClient(t, [401, 503, 401]);
  await assert.rejects(client.getIdentity(), (err) => err instanceof AuthError && /Sign in again/.test(err.message));
  assert.deepEqual(refreshes, [false, true, false]);
  assert.deepEqual(delays, [500]);
});

test("still bounds retries for persistent transient errors", async (t) => {
  const { client, refreshes, delays } = retryClient(t, [503, 503, 503, 503]);
  await assert.rejects(client.getIdentity(), (err) => err instanceof ApiError && err.status === 503);
  assert.deepEqual(refreshes, [false, false, false, false]);
  assert.deepEqual(delays, [500, 1000, 2000]);
});
