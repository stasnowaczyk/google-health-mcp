// MCP tool definitions, shared by the local (stdio) and remote (Cloudflare) servers.
// Runtime-agnostic: no Node or Workers APIs, and zod is passed in by the caller.

import { resolveRange, today, addDays, localMidnightIso, localTime, getTimeZone } from "./dates.js";
import { clean, payload, formatSleep, formatRollup, formatWorkout, dailyDate, num, round } from "./format.js";

const ok = (data) => ({ content: [{ type: "text", text: JSON.stringify(data, null, 1) }] });
const fail = (e) => ({ isError: true, content: [{ type: "text", text: e?.message || String(e) }] });

/**
 * @param server   McpServer instance (anything with registerTool(name, config, handler))
 * @param opts.client         createClient(...) result
 * @param opts.z              zod
 * @param opts.connectionInfo async () => extra fields for health_connection_status
 */
export function registerTools(server, { client, z, connectionInfo = async () => ({}) }) {
  const TIME_ZONE = getTimeZone();
  const range = {
    start_date: z.string().optional().describe("First day, YYYY-MM-DD (inclusive). Default: 6 days before end_date."),
    end_date: z.string().optional().describe(`Last day, YYYY-MM-DD (inclusive). Default: today (${TIME_ZONE}).`),
  };

  function tool(name, description, shape, handler) {
    server.registerTool(
      name,
      { description, inputSchema: z.object(shape), annotations: { readOnlyHint: true, openWorldHint: false } },
      async (args) => {
        try {
          return ok(await handler(args ?? {}));
        } catch (e) {
          return fail(e);
        }
      },
    );
  }

  // Runs fetchers independently so one missing metric does not hide the others.
  async function settle(entries) {
    const res = await Promise.allSettled(entries.map(([, fn]) => fn()));
    const out = {};
    entries.forEach(([k], i) => (out[k] = res[i].status === "fulfilled" ? res[i].value : { error: res[i].reason?.message }));
    return out;
  }

  // ---------- fetchers ----------

  async function sleepData(s, e, timeline = false) {
    const pts = await client.listPoints("sleep", "sleep", s, e, { pageSize: 25 });
    return pts.map((p) => formatSleep(p, { timeline })).sort((a, b) => (a.end < b.end ? -1 : 1));
  }

  async function hrvData(s, e) {
    const pts = await client.listPoints("daily-heart-rate-variability", "daily", s, e);
    return pts
      .map((p) => {
        const v = payload(p, "dailyHeartRateVariability");
        return {
          date: dailyDate(v),
          rmssd_ms: round(num(v.averageHeartRateVariabilityMilliseconds), 1),
          deep_sleep_rmssd_ms: round(num(v.deepSleepRootMeanSquareOfSuccessiveDifferencesMilliseconds), 1),
          non_rem_hr_bpm: num(v.nonRemHeartRateBeatsPerMinute),
          entropy: round(num(v.entropy), 2),
        };
      })
      .sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  async function rhrData(s, e) {
    const pts = await client.listPoints("daily-resting-heart-rate", "daily", s, e);
    return pts
      .map((p) => {
        const v = payload(p, "dailyRestingHeartRate");
        return { date: dailyDate(v), resting_hr_bpm: num(v.beatsPerMinute), method: v.dailyRestingHeartRateMetadata?.calculationMethod };
      })
      .sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  async function spo2Data(s, e) {
    const pts = await client.listPoints("daily-oxygen-saturation", "daily", s, e);
    return pts
      .map((p) => {
        const v = payload(p, "dailyOxygenSaturation");
        return {
          date: dailyDate(v),
          spo2_avg_pct: round(num(v.averagePercentage), 1),
          spo2_low_pct: round(num(v.lowerBoundPercentage), 1),
          spo2_high_pct: round(num(v.upperBoundPercentage), 1),
        };
      })
      .sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  async function breathingData(s, e) {
    const pts = await client.listPoints("daily-respiratory-rate", "daily", s, e);
    return pts.map((p) => clean(payload(p, "dailyRespiratoryRate"))).sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  async function activityData(s, e) {
    const types = ["steps", "distance", "active-zone-minutes", "total-calories", "active-minutes"];
    const results = await settle(types.map((t) => [t, () => client.dailyRollUp(t, s, e)]));
    const byDay = {};
    for (const [type, rows] of Object.entries(results)) {
      if (!Array.isArray(rows)) {
        byDay._errors = { ...(byDay._errors || {}), [type]: rows.error };
        continue;
      }
      for (const r of rows.map(formatRollup)) {
        const { date, ...vals } = r;
        // Express any millimetre distance values in km.
        if (vals.distance && typeof vals.distance === "object") {
          vals.distance = Object.fromEntries(
            Object.entries(vals.distance).map(([k, v]) => (/millimeters/i.test(k) && typeof v === "number" ? [k.replace(/millimeters/i, "Km"), round(v / 1e6, 2)] : [k, v])),
          );
        }
        byDay[date] = { ...(byDay[date] || { date }), ...vals };
      }
    }
    const errors = byDay._errors;
    delete byDay._errors;
    return { days: Object.values(byDay).sort((a, b) => (a.date < b.date ? -1 : 1)), ...(errors ? { unavailable: errors } : {}) };
  }

  async function zoneData(s, e) {
    const pts = await client.listPoints("active-zone-minutes", "interval", s, e, { pageSize: 10000, maxPages: 50 });
    const days = {};
    for (const p of pts) {
      const v = payload(p, "activeZoneMinutes");
      const date = localTime(v.interval?.startTime)?.slice(0, 10);
      if (!date) continue;
      const zone = (v.heartRateZone || "unknown").toLowerCase();
      const d = (days[date] ||= { date, fat_burn_min: 0, cardio_min: 0, peak_min: 0, active_zone_minutes: 0 });
      const azm = num(v.activeZoneMinutes) || 0;
      d.active_zone_minutes += azm;
      if (zone === "fat_burn") d.fat_burn_min += 1;
      else if (zone === "cardio") d.cardio_min += 1;
      else if (zone === "peak") d.peak_min += 1;
    }
    return Object.values(days).sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  // ---------- tools ----------

  tool(
    "health_daily_overview",
    "One-call recovery snapshot for a day: last night's sleep (duration, stages, efficiency), HRV, resting HR, SpO2, breathing rate, steps and Active Zone Minutes, plus a 7-day baseline for HRV and resting HR. Best first call for 'how did I sleep / am I recovered / should I train hard today'.",
    { date: z.string().optional().describe(`Day to summarise, YYYY-MM-DD. Default: today (${TIME_ZONE}).`) },
    async ({ date }) => {
      const [d] = resolveRange(date, date, { defaultDays: 1 });
      const base = addDays(d, -7);
      const r = await settle([
        ["sleep", () => sleepData(d, d)],
        ["hrv", () => hrvData(base, d)],
        ["rhr", () => rhrData(base, d)],
        ["spo2", () => spo2Data(d, d)],
        ["breathing", () => breathingData(d, d)],
        ["activity", () => activityData(d, d)],
      ]);
      const avg = (rows, k) => {
        const v = Array.isArray(rows) ? rows.filter((x) => x.date < d && typeof x[k] === "number").map((x) => x[k]) : [];
        return v.length ? round(v.reduce((a, b) => a + b, 0) / v.length, 1) : undefined;
      };
      const pick = (rows) => (Array.isArray(rows) ? rows.find((x) => x.date === d) ?? null : rows);
      return {
        date: d,
        sleep: Array.isArray(r.sleep) ? r.sleep : r.sleep,
        hrv: pick(r.hrv),
        hrv_7d_avg_rmssd_ms: avg(r.hrv, "rmssd_ms"),
        resting_hr: pick(r.rhr),
        resting_hr_7d_avg_bpm: avg(r.rhr, "resting_hr_bpm"),
        spo2: Array.isArray(r.spo2) ? r.spo2[0] ?? null : r.spo2,
        breathing_rate: Array.isArray(r.breathing) ? r.breathing[0] ?? null : r.breathing,
        activity: r.activity?.days ? r.activity.days[0] ?? null : r.activity,
        note: "Sleep is assigned to the day you woke up. Null means no data synced for that day yet.",
      };
    },
  );

  tool(
    "health_sleep",
    "Sleep sessions per night: bed/wake times, time asleep, awake time, efficiency, minutes and % in light/deep/REM, awakenings. Nights are dated by the morning you woke up. Set include_timeline for the minute-by-minute stage timeline (use for 1-3 nights only).",
    { ...range, include_timeline: z.boolean().optional().describe("Include stage-by-stage timeline. Default false.") },
    async ({ start_date, end_date, include_timeline }) => {
      const [s, e] = resolveRange(start_date, end_date);
      const nights = await sleepData(s, e, include_timeline);
      const main = nights.filter((n) => n.main_sleep !== false && typeof n.asleep_min === "number");
      const avg = (k) => (main.length ? round(main.reduce((a, n) => a + (n[k] || 0), 0) / main.length, 0) : undefined);
      return { range: [s, e], nights, averages_main_sleep: main.length ? { asleep_min: avg("asleep_min"), efficiency_pct: avg("efficiency_pct"), nights: main.length } : undefined };
    },
  );

  tool(
    "health_hrv",
    "Daily heart rate variability (RMSSD in ms, measured during sleep), deep-sleep RMSSD and non-REM heart rate. Higher than your own baseline usually means better recovery.",
    range,
    async ({ start_date, end_date }) => {
      const [s, e] = resolveRange(start_date, end_date);
      return { range: [s, e], days: await hrvData(s, e) };
    },
  );

  tool(
    "health_resting_heart_rate",
    "Daily resting heart rate (bpm). A rise of 3+ bpm above your normal can signal fatigue, illness or poor recovery.",
    range,
    async ({ start_date, end_date }) => {
      const [s, e] = resolveRange(start_date, end_date);
      return { range: [s, e], days: await rhrData(s, e) };
    },
  );

  tool(
    "health_spo2_and_breathing",
    "Nightly blood oxygen (SpO2 average/low/high %) and breathing rate (breaths per minute during sleep).",
    range,
    async ({ start_date, end_date }) => {
      const [s, e] = resolveRange(start_date, end_date);
      return { range: [s, e], ...(await settle([["spo2", () => spo2Data(s, e)], ["breathing_rate", () => breathingData(s, e)]])) };
    },
  );

  tool(
    "health_activity",
    "Daily activity totals: steps, distance (km), Active Zone Minutes, active minutes and total calories.",
    range,
    async ({ start_date, end_date }) => {
      const [s, e] = resolveRange(start_date, end_date, { maxDays: 90 });
      return { range: [s, e], ...(await activityData(s, e)) };
    },
  );

  tool(
    "health_heart_rate_zones",
    "Minutes per day in Fitbit heart-rate zones (fat burn, cardio, peak) and total Active Zone Minutes (cardio/peak count double).",
    range,
    async ({ start_date, end_date }) => {
      const [s, e] = resolveRange(start_date, end_date, { maxDays: 31 });
      return { range: [s, e], days: await zoneData(s, e) };
    },
  );

  tool(
    "health_heart_rate_intraday",
    "Heart rate through one day in fixed windows (avg/min/max per window). Useful to look at a workout, a stressful day or night-time HR.",
    {
      date: z.string().optional().describe("Day, YYYY-MM-DD. Default: today."),
      window_minutes: z.number().int().min(1).max(240).optional().describe("Window size in minutes. Default 15."),
    },
    async ({ date, window_minutes = 15 }) => {
      const [d] = resolveRange(date, date, { defaultDays: 1 });
      const rows = await client.rollUp("heart-rate", localMidnightIso(d), localMidnightIso(addDays(d, 1)), window_minutes * 60);
      return { date: d, window_minutes, points: rows.map(formatRollup).filter((r) => Object.keys(r).length > 1).sort((a, b) => (a.date < b.date ? -1 : 1)) };
    },
  );

  tool(
    "health_workouts",
    "Workouts / exercise sessions recorded by Fitbit: type, duration, distance, average HR, calories, pace, time in HR zones, cadence.",
    range,
    async ({ start_date, end_date }) => {
      const [s, e] = resolveRange(start_date, end_date, { defaultDays: 14 });
      const pts = await client.listPoints("exercise", "session", s, e, { pageSize: 25 });
      return { range: [s, e], workouts: pts.map(formatWorkout).sort((a, b) => (a.start < b.start ? -1 : 1)) };
    },
  );

  tool(
    "health_vo2max",
    "Daily cardio fitness score (estimated VO2 max, ml/kg/min) and fitness level.",
    range,
    async ({ start_date, end_date }) => {
      const [s, e] = resolveRange(start_date, end_date, { defaultDays: 30 });
      const pts = await client.listPoints("daily-vo2-max", "daily", s, e);
      return {
        range: [s, e],
        days: pts.map((p) => {
          const v = payload(p, "dailyVo2Max");
          return { date: dailyDate(v), vo2max: round(num(v.vo2Max), 1), level: v.cardioFitnessLevel, estimated: v.estimated };
        }).sort((a, b) => (a.date < b.date ? -1 : 1)),
      };
    },
  );

  tool(
    "health_connection_status",
    "Checks the Fitbit / Google Health connection (signed in, token works). Use when data looks missing or a tool reports an auth error.",
    {},
    async () => {
      const [identity] = await Promise.allSettled([client.getIdentity()]);
      return {
        connected: identity.status === "fulfilled",
        ...(identity.status === "rejected" ? { error: identity.reason?.message } : {}),
        today: today(),
        time_zone: TIME_ZONE,
        ...(await connectionInfo()),
      };
    },
  );
}
