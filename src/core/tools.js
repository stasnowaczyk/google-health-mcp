// MCP tools and prompts, shared by the local (stdio) and remote (Cloudflare) servers.

import { z } from "zod";
import { resolveRange, today, addDays, localMidnightIso, localTime, withTimeZone } from "./dates.js";
import { assessReadiness, MIN_BASELINE_DAYS } from "./readiness.js";
import { average, civilDate, clean, formatSleep, formatWorkout, minutes, num, omit, parseTcxRoute, round } from "./format.js";

const DATA_TYPES = {
  // daily summaries
  "daily-heart-rate-variability": "daily", "daily-resting-heart-rate": "daily", "daily-heart-rate-zones": "daily",
  "daily-oxygen-saturation": "daily", "daily-respiratory-rate": "daily", "daily-vo2-max": "daily",
  "daily-sleep-temperature-derivations": "daily",
  // samples
  weight: "sample", "body-fat": "sample", height: "sample", "core-body-temperature": "sample", "blood-glucose": "sample",
  "heart-rate": "sample", "heart-rate-variability": "sample", "oxygen-saturation": "sample",
  "respiratory-rate-sleep-summary": "sample", "vo2-max": "sample", "run-vo2-max": "sample",
  // intervals
  steps: "interval", distance: "interval", floors: "interval", altitude: "interval", "active-energy-burned": "interval",
  "active-minutes": "interval", "activity-level": "interval", "sedentary-period": "interval", "swim-lengths-data": "interval",
  "active-zone-minutes": "interval", "time-in-heart-rate-zone": "interval",
  // sessions
  sleep: "sleep", exercise: "session", "nutrition-log": "session", "hydration-log": "session",
  electrocardiogram: "session", "irregular-rhythm-notification": "session", "mindfulness-session": "session",
};

/** Fields of health_activity, by the data type whose daily roll-up they come from. */
const ACTIVITY = {
  steps: (v) => ({ steps: num(v.countSum) }),
  distance: (v) => ({ distance_km: round(num(v.millimetersSum) / 1e6, 2) }),
  floors: (v) => ({ floors: num(v.countSum) }),
  altitude: (v) => ({ elevation_gain_m: round(num(v.gainMillimetersSum) / 1000, 0) }),
  "active-zone-minutes": (v) => ({ active_zone_minutes: zoneMinutes(v).active_zone_minutes }),
  "active-minutes": (v) => ({
    active_min: Object.fromEntries((v.activeMinutesRollupByActivityLevel || []).map((x) => [x.activityLevel.toLowerCase(), num(x.activeMinutesSum)])),
  }),
  "sedentary-period": (v) => ({ sedentary_min: minutes(v.durationSum) }),
  "active-energy-burned": (v) => ({ active_kcal: round(v.kcalSum, 0) }),
  "total-calories": (v) => ({ total_kcal: round(v.kcalSum, 0) }),
};

/** Google sums Active Zone Minutes, where each cardio or peak minute counts twice. */
function zoneMinutes(v) {
  const [fatBurn, cardio, peak] = [v.sumInFatBurnHeartZone, v.sumInCardioHeartZone, v.sumInPeakHeartZone].map((x) => num(x) || 0);
  return { fat_burn_min: fatBurn, cardio_min: cardio / 2, peak_min: peak / 2, active_zone_minutes: fatBurn + cardio + peak };
}

/** "daily-vo2-max" -> "dailyVo2Max", the key a data point keeps its values under. */
const camel = (type) => type.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const byDate = (a, b) => ((a.date || a.time || a.start || "") < (b.date || b.time || b.start || "") ? -1 : 1);
const sampleAt = (v) => localTime(v.sampleTime?.physicalTime);
const span = (v) => ({ start: localTime(v.interval?.startTime), end: localTime(v.interval?.endTime) });

/** Runs fetchers independently, so one failing metric becomes { error } and does not hide the others. */
async function settle(fetchers) {
  const results = await Promise.allSettled(Object.values(fetchers).map((fetcher) => fetcher()));
  return Object.fromEntries(Object.keys(fetchers).map((k, i) => [k, results[i].status === "fulfilled" ? results[i].value : { error: results[i].reason.message }]));
}
const errorsIn = (results) => {
  const failed = Object.entries(results).filter(([, v]) => v.error);
  return failed.length ? Object.fromEntries(failed.map(([k, v]) => [k, v.error])) : undefined;
};
const rows = (result) => (Array.isArray(result) ? result : []);

// Google sets mainSleep to true on one sleep per day and leaves it out for naps.
const isMainNight = (n) => n.main_sleep === true && typeof n.asleep_min === "number";

/**
 * @param server   McpServer instance
 * @param opts.client         createClient(...) result
 * @param opts.timeZone       IANA time zone of the person asking
 * @param opts.connectionInfo async () => extra fields for health_connection_status
 * @param opts.updateNotice   async () => text about a newer version, or undefined
 */
export function registerTools(server, { client, timeZone, connectionInfo = async () => ({}), updateNotice = async () => undefined }) {
  function tool(name, description, shape, handler) {
    server.registerTool(
      name,
      { description, inputSchema: z.object(shape), annotations: { readOnlyHint: true, openWorldHint: false } },
      async (args) => {
        const result = await withTimeZone(timeZone, () => handler(args ?? {})).then(
          (data) => ({ content: [{ type: "text", text: JSON.stringify(data) }] }),
          (e) => ({ isError: true, content: [{ type: "text", text: e.message }] }),
        );
        const notice = await updateNotice();
        if (notice) result.content.push({ type: "text", text: notice });
        return result;
      },
    );
  }

  /** A tool over a date range; the handler gets the first and last day. */
  function rangeTool(name, description, { defaultDays = 7, maxDays = 366, ...shape }, handler) {
    const range = {
      start_date: z.string().optional().describe(`First day, YYYY-MM-DD. Default: ${defaultDays} days ending on end_date. At most ${maxDays} days.`),
      end_date: z.string().optional().describe(`Last day, YYYY-MM-DD (inclusive). Default: today (${timeZone}).`),
    };
    tool(name, description, { ...range, ...shape }, async ({ start_date, end_date, ...args }) => {
      const [s, e] = resolveRange(start_date, end_date, { defaultDays, maxDays });
      return { range: [s, e], ...(await handler(s, e, args)) };
    });
  }

  const dayShape = { date: z.string().optional().describe(`Day, YYYY-MM-DD. Default: today (${timeZone}).`) };
  const resolveDay = (date) => resolveRange(date, date, { defaultDays: 1 })[0];

  // ---------- fetchers ----------

  /** Data points of one type as records, oldest first. */
  async function records(type, s, e, format, opts) {
    const points = await client.listPoints(type, DATA_TYPES[type], s, e, opts);
    return points.map((p) => format(p[camel(type)], p)).sort(byDate);
  }

  /** Daily totals of several data types merged into one record per day. */
  async function dailyTotals(formats, s, e) {
    const results = await settle(Object.fromEntries(Object.keys(formats).map((type) => [type, () => client.dailyRollUp(type, s, e)])));
    const days = {};
    for (const [type, format] of Object.entries(formats)) {
      for (const row of rows(results[type])) {
        const date = civilDate(row.civilStartTime);
        days[date] ||= { date };
        if (row[camel(type)]) Object.assign(days[date], format(row[camel(type)]));
      }
    }
    return { days: Object.values(days).sort(byDate), unavailable: errorsIn(results) };
  }

  const sleepData = (s, e, timeline) => records("sleep", s, e, (v) => formatSleep(v, { timeline }), { pageSize: 25 });

  const hrvData = (s, e) =>
    records("daily-heart-rate-variability", s, e, (v) => ({
      date: civilDate(v),
      rmssd_ms: round(num(v.averageHeartRateVariabilityMilliseconds), 1),
      deep_sleep_rmssd_ms: round(num(v.deepSleepRootMeanSquareOfSuccessiveDifferencesMilliseconds), 1),
      non_rem_hr_bpm: num(v.nonRemHeartRateBeatsPerMinute),
    }));

  const rhrData = (s, e) =>
    records("daily-resting-heart-rate", s, e, (v) => ({ date: civilDate(v), resting_hr_bpm: num(v.beatsPerMinute) }));

  const spo2Data = (s, e) =>
    records("daily-oxygen-saturation", s, e, (v) => ({
      date: civilDate(v),
      spo2_avg_pct: round(num(v.averagePercentage), 1),
      spo2_low_pct: round(num(v.lowerBoundPercentage), 1),
      spo2_high_pct: round(num(v.upperBoundPercentage), 1),
    }));

  const breathingData = (s, e) =>
    records("daily-respiratory-rate", s, e, (v) => ({ date: civilDate(v), breaths_per_min: round(num(v.breathsPerMinute), 1) }));

  const workoutData = (s, e) => client.listPoints("exercise", "session", s, e, { pageSize: 25 });

  // ---------- tools ----------

  tool(
    "health_daily_overview",
    "Everything about one day in one call: last night's sleep, HRV and resting heart rate with their 7-day averages, SpO2, breathing rate, steps and activity. Best first call for 'how did I sleep' or 'how was my day'. For a training decision use health_readiness.",
    dayShape,
    async ({ date }) => {
      const d = resolveDay(date);
      const weekAgo = addDays(d, -7);
      const r = await settle({
        sleep: () => sleepData(d, d),
        hrv: () => hrvData(weekAgo, d),
        rhr: () => rhrData(weekAgo, d),
        spo2: () => spo2Data(d, d),
        breathing: () => breathingData(d, d),
        activity: () => dailyTotals(ACTIVITY, d, d),
      });
      const onDay = (result) => (Array.isArray(result) ? result.find((x) => x.date === d) ?? null : result);
      const before = (result, key) => round(average(rows(result).filter((x) => x.date < d).map((x) => x[key])), 1);
      return {
        date: d,
        sleep: r.sleep,
        hrv: onDay(r.hrv),
        hrv_7d_avg_rmssd_ms: before(r.hrv, "rmssd_ms"),
        resting_hr: onDay(r.rhr),
        resting_hr_7d_avg_bpm: before(r.rhr, "resting_hr_bpm"),
        spo2: onDay(r.spo2),
        breathing_rate: onDay(r.breathing),
        activity: onDay(r.activity.days),
        activity_unavailable: r.activity.unavailable,
        note: "Sleep is assigned to the day you woke up. Null or empty means nothing has synced for that day yet.",
      };
    },
  );

  tool(
    "health_readiness",
    "Training call for a day: 'should I train hard today' or 'am I recovered'. Compares HRV and resting heart rate with your own 28-day baseline and last night's sleep with your usual. Returns a verdict (hard_ok, easy, rest, or unknown when data is missing) with reasons. Needs about a week of data. Not medical advice.",
    dayShape,
    async ({ date }) => {
      const d = resolveDay(date);
      const r = await settle({
        hrv: () => hrvData(addDays(d, -28), d),
        rhr: () => rhrData(addDays(d, -28), d),
        sleep: () => sleepData(addDays(d, -14), d),
      });
      const nights = rows(r.sleep).filter(isMainNight).map((n) => ({ date: n.night_ending, asleep_min: n.asleep_min }));
      const on = (list, key) => rows(list).findLast((x) => x.date === d)?.[key] ?? null;
      const before = (list, key) => rows(list).filter((x) => x.date < d && typeof x[key] === "number").map((x) => x[key]);
      return {
        date: d,
        ...assessReadiness({
          hrv: on(r.hrv, "rmssd_ms"),
          hrvHistory: before(r.hrv, "rmssd_ms"),
          rhr: on(r.rhr, "resting_hr_bpm"),
          rhrHistory: before(r.rhr, "resting_hr_bpm"),
          sleepMin: on(nights, "asleep_min"),
          sleepHistory: before(nights, "asleep_min"),
        }),
        baseline: `HRV and resting HR: previous 28 days (at least ${MIN_BASELINE_DAYS} needed). Sleep: previous 14 nights.`,
        unavailable: errorsIn(r),
        note: "Based on your own trends, not medical advice. If you feel ill, rest whatever the numbers say.",
      };
    },
  );

  rangeTool(
    "health_sleep",
    "Sleep per night: bed and wake times, time asleep, efficiency, minutes and % in light, deep and REM, awakenings, plus averages. Naps are listed but not averaged. Nights are dated by the morning you woke up.",
    { include_timeline: z.boolean().optional().describe("Add the stage-by-stage timeline. Long: use for 1-3 nights. Default false.") },
    async (s, e, { include_timeline }) => {
      const nights = await sleepData(s, e, include_timeline);
      const main = nights.filter(isMainNight);
      const avg = (key) => round(average(main.map((n) => n[key])), 0);
      return { nights, averages_main_sleep: main.length ? { asleep_min: avg("asleep_min"), efficiency_pct: avg("efficiency_pct"), nights: main.length } : undefined };
    },
  );

  rangeTool(
    "health_hrv",
    "Heart rate variability per night (RMSSD in ms), deep-sleep RMSSD and non-REM heart rate. Compare with the person's own baseline: higher usually means better recovery.",
    {},
    async (s, e) => ({ days: await hrvData(s, e) }),
  );

  rangeTool(
    "health_resting_heart_rate",
    "Resting heart rate per day (bpm). 3+ bpm above the person's normal can signal fatigue, illness or poor recovery.",
    {},
    async (s, e) => ({ days: await rhrData(s, e) }),
  );

  rangeTool(
    "health_spo2_and_breathing",
    "Blood oxygen (SpO2 average, low and high %) and breathing rate (breaths per minute) during sleep, per night.",
    {},
    (s, e) => settle({ spo2: () => spo2Data(s, e), breathing_rate: () => breathingData(s, e) }),
  );

  rangeTool(
    "health_activity",
    "Daily activity totals: steps, distance, floors, elevation gain, Active Zone Minutes, active minutes by intensity, sedentary time, active and total calories. For single workouts use health_workouts.",
    { maxDays: 90 },
    (s, e) => dailyTotals(ACTIVITY, s, e),
  );

  rangeTool(
    "health_heart_rate_zones",
    "Minutes per day in the fat burn, cardio and peak heart-rate zones, and Active Zone Minutes (cardio and peak count double). Use for training intensity. For heart rate within a day use health_heart_rate_intraday.",
    { maxDays: 90 },
    (s, e) => dailyTotals({ "active-zone-minutes": zoneMinutes }, s, e),
  );

  tool(
    "health_heart_rate_intraday",
    "Heart rate through one day in fixed windows (avg, min, max). Use for a workout, a stressful day or the night.",
    { ...dayShape, window_minutes: z.number().int().min(1).max(240).optional().describe("Window size in minutes. Default 15.") },
    async ({ date, window_minutes = 15 }) => {
      const d = resolveDay(date);
      const windows = await client.rollUp("heart-rate", localMidnightIso(d), localMidnightIso(addDays(d, 1)), window_minutes * 60);
      return {
        date: d,
        window_minutes,
        points: windows
          .filter((w) => w.heartRate)
          .map((w) => ({ time: localTime(w.startTime), avg: round(w.heartRate.beatsPerMinuteAvg, 0), min: w.heartRate.beatsPerMinuteMin, max: w.heartRate.beatsPerMinuteMax }))
          .sort(byDate),
      };
    },
  );

  rangeTool(
    "health_workouts",
    "Recorded workouts: type, duration, distance, average heart rate, calories, pace, time in heart-rate zones, cadence and whether there is a GPS route (see health_workout_route).",
    { defaultDays: 14 },
    async (s, e) => ({ workouts: (await workoutData(s, e)).map((p) => formatWorkout(p.exercise)).sort(byDate) }),
  );

  rangeTool(
    "health_workout_route",
    "GPS route of one workout: start and end point, distance, elevation gain, map bounds and thinned track points. Takes the latest GPS workout in the range unless start_time picks one.",
    {
      defaultDays: 14,
      start_time: z.string().optional().describe("Workout start as shown by health_workouts, e.g. '2026-12-06 10:15'."),
      max_points: z.number().int().min(10).max(1000).optional().describe("Track points returned. Default 150."),
    },
    async (s, e, { start_time, max_points = 150 }) => {
      const workouts = (await workoutData(s, e))
        .filter((p) => p.exercise.exerciseMetadata?.hasGps)
        .map((p) => ({ id: p.dataPointName, ...formatWorkout(p.exercise) }))
        .sort(byDate);
      if (!workouts.length) return { route: null, note: "No workouts with GPS in this range." };
      const pick = start_time ? workouts.find((w) => w.start.startsWith(start_time.trim())) : workouts.at(-1);
      if (!pick) return { route: null, gps_workouts: workouts.map(({ start, type }) => ({ start, type })), note: "No GPS workout starts at that time. Pick one of gps_workouts." };
      const { id, start, type, name, active_min } = pick;
      return { workout: { start, type, name, active_min }, route: parseTcxRoute(await client.exportTcx(id), max_points) };
    },
  );

  rangeTool(
    "health_vo2max",
    "Cardio fitness (estimated VO2 max, ml/kg/min): daily score with fitness level, single readings and per-run values. It changes slowly, so compare weeks, not days.",
    { defaultDays: 30 },
    (s, e) =>
      settle({
        days: () => records("daily-vo2-max", s, e, (v) => ({ date: civilDate(v), vo2max: round(num(v.vo2Max), 1), level: v.cardioFitnessLevel, estimated: v.estimated })),
        readings: () => records("vo2-max", s, e, (v) => ({ time: sampleAt(v), vo2max: round(num(v.vo2Max), 1), method: v.measurementMethod })),
        runs: () => records("run-vo2-max", s, e, (v) => ({ time: sampleAt(v), vo2max: round(num(v.runVo2Max), 1) })),
      }),
  );

  rangeTool(
    "health_body",
    "Weight (kg), body fat (%), height and BMI, from a smart scale or logged by hand.",
    { defaultDays: 90, maxDays: 730 },
    async (s, e) => {
      const r = await settle({
        weight: () => records("weight", s, e, (v) => ({ time: sampleAt(v), weight_kg: round(num(v.weightGrams) / 1000, 2), notes: v.notes })),
        body_fat: () => records("body-fat", s, e, (v) => ({ time: sampleAt(v), body_fat_pct: round(num(v.percentage), 1) })),
        height: () => records("height", "2000-01-01", e, (v) => ({ time: sampleAt(v), cm: round(num(v.heightMillimeters) / 10, 1) }), { maxPages: 2 }),
      });
      const height = r.height.error ? undefined : r.height.at(-1)?.cm;
      if (height) for (const w of rows(r.weight)) w.bmi = round(w.weight_kg / (height / 100) ** 2, 1);
      return { weight: r.weight, body_fat: r.body_fat, height_cm: r.height.error ? r.height : height ?? null };
    },
  );

  rangeTool(
    "health_temperature",
    "Skin temperature during sleep next to the personal baseline (°C), and logged core body temperature. A rise over several nights can come with illness, alcohol, heat or the menstrual cycle; one warm night means little.",
    { defaultDays: 14 },
    (s, e) =>
      settle({
        nightly_skin_temperature: () => records("daily-sleep-temperature-derivations", s, e, (v) => ({ date: civilDate(v), ...clean(omit(v, ["date"])) })),
        core_body_temperature: () => records("core-body-temperature", s, e, (v) => ({ time: sampleAt(v), celsius: round(num(v.temperatureCelsius), 2), location: v.measurementLocation })),
      }),
  );

  rangeTool(
    "health_nutrition_and_hydration",
    "Logged food and water: daily calories, macros and water intake, optionally each meal.",
    { maxDays: 90, include_meals: z.boolean().optional().describe("List each logged meal. Default false.") },
    async (s, e, { include_meals }) => {
      const r = await settle({
        totals: () => dailyTotals({ "nutrition-log": (v) => ({ nutrition: clean(v) }), "hydration-log": (v) => ({ hydration: clean(v) }) }, s, e),
        ...(include_meals && { meals: () => records("nutrition-log", s, e, (v) => ({ start: span(v).start, ...clean(omit(v, ["interval"])) })) }),
      });
      return { ...r.totals, meals: r.meals };
    },
  );

  rangeTool(
    "health_blood_glucose",
    "Blood glucose readings (mg/dL and mmol/L) with meal timing, logged by hand or synced from a meter. As recorded, not medical advice.",
    { defaultDays: 14 },
    async (s, e) => ({
      readings: await records("blood-glucose", s, e, (v) => {
        const mg = num(v.bloodGlucoseMilligramsPerDeciliter);
        return { time: sampleAt(v), mg_dl: round(mg, 0), mmol_l: round(mg / 18.016, 1), meal: v.mealType, timing: v.measurementTiming, source: v.measurementSource, specimen: v.specimen, notes: v.notes };
      }),
    }),
  );

  rangeTool(
    "health_heart_rhythm",
    "ECG recordings (result such as normal sinus rhythm or atrial fibrillation, average heart rate) and irregular rhythm notifications, as reported by the device. Not a diagnosis.",
    { defaultDays: 90, maxDays: 730 },
    async (s, e) => ({
      ...(await settle({
        ecg: () => records("electrocardiogram", s, e, (v) => ({ start: span(v).start, result: v.resultClassification, avg_hr_bpm: num(v.beatsPerMinuteAvg), lead: v.leadNumber, device: clean(v.medicalDeviceInfo) })),
        irregular_rhythm_notifications: () => records("irregular-rhythm-notification", s, e, (v) => ({ ...span(v), alert_windows: clean(v.alertWindows) })),
      })),
      note: "Device-reported results only. Talk to a doctor about any rhythm finding.",
    }),
  );

  rangeTool(
    "health_mindfulness",
    "Mindfulness and meditation sessions: start, end and, where available, heart rate during the session.",
    { defaultDays: 30 },
    async (s, e) => ({ sessions: await records("mindfulness-session", s, e, (v) => ({ ...span(v), ...clean(omit(v, ["interval"])) })) }),
  );

  rangeTool(
    "health_raw_data",
    "Records of any Google Health data type, newest last, for questions the other tools do not cover (floors per hour, swim lengths, SpO2 samples, time in heart-rate zones).",
    {
      maxDays: 90,
      data_type: z.enum(Object.keys(DATA_TYPES)).describe("Google Health data type."),
      limit: z.number().int().min(1).max(500).optional().describe("Max records returned (latest kept). Default 100."),
    },
    async (s, e, { data_type, limit = 100 }) => {
      const points = await client.listPoints(data_type, DATA_TYPES[data_type], s, e, { pageSize: 10000, maxItems: limit });
      return {
        data_type,
        ...(points.truncated
          ? { note: "Google has more data in this range than was read. Use a shorter date range or a higher limit to get the rest." }
          : { total: points.length }),
        records: points.slice(0, limit).reverse().map((p) => clean(omit(p[camel(data_type)], ["waveformSamples"]))),
      };
    },
  );

  tool(
    "health_connection_status",
    "Checks that the Google Health connection works. Use when data looks missing or a tool reports a sign-in or permission error.",
    {},
    async () => {
      const { identity } = await settle({ identity: client.getIdentity });
      return { connected: !identity.error, error: identity.error, today: today(), time_zone: timeZone, ...(await connectionInfo()) };
    },
  );

  // ---------- prompts (shown in the client's prompt menu) ----------

  const prompt = (name, title, description, text) =>
    server.registerPrompt(name, { title, description }, () => ({ messages: [{ role: "user", content: { type: "text", text } }] }));

  prompt(
    "daily_check_in",
    "Daily check-in",
    "Morning readiness check: recovery, sleep and a training call for today.",
    "Do my daily health check-in with Google Health. Call health_readiness for today and health_sleep for last night. In 5 lines or fewer: the verdict (train hard, easy or rest) and why, my sleep last night (duration, bedtime, deep and REM), and one concrete thing to do today. Compare with my own baselines, not population norms. Do not give medical advice.",
  );

  prompt(
    "weekly_review",
    "Weekly review",
    "Review of the last 7 days: sleep, recovery, activity and workouts, with trends and one focus for next week.",
    "Do my weekly health review with Google Health for the last 7 days. Use health_sleep, health_hrv, health_resting_heart_rate, health_activity and health_workouts (and health_readiness for today). Cover: average sleep and bedtime consistency, HRV and resting heart rate trend against my baseline, steps and Active Zone Minutes, workouts done. Point out the best and worst day, any pattern (for example late bedtimes before low-HRV mornings), and end with one specific focus for next week. Keep it short and concrete, with numbers. Do not give medical advice.",
  );
}
