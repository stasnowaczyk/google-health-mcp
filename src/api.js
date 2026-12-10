// Thin Google Health API client: auth headers, retries, pagination, chunking.

import { API_BASE } from "./config.js";
import { getAccessToken, AuthError } from "./auth.js";
import { addDays, daysBetween, toCivilDate } from "./dates.js";

export class ApiError extends Error {
  constructor(message, status, reason) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function explain(status, body) {
  const err = body?.error || {};
  const reason = err.details?.find((d) => d.reason)?.reason || err.status || "";
  if (reason === "ACCOUNT_NOT_LINKED" || /not linked/i.test(err.message || "")) {
    return "Twoje konto Google nie jest połączone z Google Health. Otwórz aplikację Google Health/Fitbit na telefonie i zaloguj się tym samym kontem Google.";
  }
  if (reason === "MISSING_OAUTH_SCOPE" || status === 403) {
    return `Brak uprawnień (${reason || status}). Uruchom ponownie: ./fitbit setup i zaznacz wszystkie zgody.`;
  }
  return `Google Health API ${status}${reason ? ` ${reason}` : ""}: ${err.message || "unknown error"}`;
}

export async function request(path, { method = "GET", query, body } = {}) {
  const url = new URL(API_BASE + path);
  for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== "") url.searchParams.set(k, v);

  let forceRefresh = false;
  for (let attempt = 0; attempt < 4; attempt++) {
    const token = await getAccessToken({ forceRefresh });
    forceRefresh = false;
    const res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.ok) return res.json();
    const payload = await res.json().catch(() => ({}));
    if (res.status === 401 && attempt === 0) {
      forceRefresh = true; // refresh the access token and retry once
      continue;
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      await sleep(500 * 2 ** attempt);
      continue;
    }
    if (res.status === 401) throw new AuthError("Google odrzucił token. Uruchom ponownie: ./fitbit setup");
    throw new ApiError(explain(res.status, payload), res.status);
  }
  throw new ApiError("Google Health API: zbyt wiele nieudanych prób.", 0);
}

// "heart-rate-variability" -> "heart_rate_variability"
const snake = (type) => type.replace(/-/g, "_");

// Filter field per record kind (see developers.google.com/health/filters).
function filterFor(type, kind, start, endExclusive) {
  const t = snake(type);
  const field = {
    daily: `${t}.date`,
    interval: `${t}.interval.civil_start_time`,
    sample: `${t}.sample_time.civil_time`,
    sleep: `${t}.interval.civil_end_time`, // a night belongs to the day you wake up
    session: `${t}.interval.civil_start_time`,
  }[kind];
  return `${field} >= "${start}" AND ${field} < "${endExclusive}"`;
}

/**
 * Lists de-duplicated data points (reconcile) for civil dates [start, end] inclusive.
 * kind: daily | interval | sample | sleep | session
 */
export async function listPoints(type, kind, start, end, { maxPages = 20, pageSize } = {}) {
  const out = [];
  let pageToken;
  for (let i = 0; i < maxPages; i++) {
    const data = await request(`/dataTypes/${type}/dataPoints:reconcile`, {
      query: { filter: filterFor(type, kind, start, addDays(end, 1)), pageToken, pageSize },
    });
    out.push(...(data.dataPoints || []));
    pageToken = data.nextPageToken;
    if (!pageToken) break;
  }
  return out;
}

/**
 * Daily aggregates for civil dates [start, end] inclusive. Splits the range
 * into chunks to respect the API's 14 / 90 day limits.
 */
export async function dailyRollUp(type, start, end) {
  const maxSpan = ["heart-rate", "active-minutes", "calories-in-heart-rate-zone", "total-calories"].includes(type) ? 14 : 90;
  const out = [];
  let chunkStart = start;
  while (daysBetween(chunkStart, end) >= 0) {
    const chunkEnd = daysBetween(chunkStart, end) + 1 > maxSpan ? addDays(chunkStart, maxSpan - 1) : end;
    let pageToken;
    do {
      const data = await request(`/dataTypes/${type}/dataPoints:dailyRollUp`, {
        method: "POST",
        body: {
          range: { start: toCivilDate(chunkStart), end: toCivilDate(addDays(chunkEnd, 1)) },
          windowSizeDays: 1,
          pageToken,
        },
      });
      out.push(...(data.rollupDataPoints || []));
      pageToken = data.nextPageToken;
    } while (pageToken);
    chunkStart = addDays(chunkEnd, 1);
  }
  return out;
}

/** Physical-time aggregates in fixed windows (e.g. heart rate every 5 minutes). */
export async function rollUp(type, startTime, endTime, windowSeconds) {
  const out = [];
  let pageToken;
  do {
    const data = await request(`/dataTypes/${type}/dataPoints:rollUp`, {
      method: "POST",
      body: { range: { startTime, endTime }, windowSize: `${windowSeconds}s`, pageToken },
    });
    out.push(...(data.rollupDataPoints || []));
    pageToken = data.nextPageToken;
  } while (pageToken);
  return out;
}

export const getIdentity = () => request("/identity");
export const getDevices = () => request("/pairedDevices");
