import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, civilToString, daysBetween, localMidnightIso, localTime, pickTimeZone, resolveRange, withTimeZone } from "../src/core/dates.js";

test("date helpers", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(daysBetween("2026-03-01", "2026-03-08"), 7);
  assert.deepEqual(resolveRange("2026-12-01", "2026-12-07"), ["2026-12-01", "2026-12-07"]);
  assert.throws(() => resolveRange("2026-12-07", "2026-12-01"));
  assert.equal(civilToString({ year: 2026, month: 1, day: 5 }), "2026-01-05");
});

test("local midnight is right all year, including the days the clocks change", () => {
  const expected = {
    "Europe/Warsaw": { "2026-12-10": "+01:00", "2026-07-19": "+02:00", "2026-03-29": "+01:00", "2026-10-25": "+02:00" },
    "America/New_York": { "2026-03-08": "-05:00", "2026-11-01": "-04:00" },
    "Australia/Sydney": { "2026-10-04": "+10:00", "2026-04-05": "+11:00" },
  };
  for (const [zone, days] of Object.entries(expected)) {
    for (const [day, offset] of Object.entries(days)) {
      assert.equal(withTimeZone(zone, () => localMidnightIso(day)), `${day}T00:00:00${offset}`);
    }
  }
});

test("resolveRange rejects impossible dates at either end of a range", () => {
  for (const date of ["2026-02-29", "2026-04-31", "2026-00-01", "2026-13-01", "2026-03-00"]) {
    assert.throws(() => resolveRange(date, "2026-12-31"), /valid calendar date/);
    assert.throws(() => resolveRange(undefined, date), /valid calendar date/);
  }
});

test("resolveRange validates the end date before deriving the start", () => {
  assert.throws(() => resolveRange(undefined, "bad-date"), /YYYY-MM-DD/);
});

test("resolveRange treats an empty date as not provided", () => {
  assert.deepEqual(resolveRange("", "2026-03-01"), ["2026-02-23", "2026-03-01"]);
  assert.deepEqual(resolveRange("", ""), resolveRange());
});

test("resolveRange accepts leap days and keeps the inclusive default range", () => {
  assert.deepEqual(resolveRange(undefined, "2024-02-29"), ["2024-02-23", "2024-02-29"]);
  assert.deepEqual(resolveRange("2024-02-29", "2024-03-01"), ["2024-02-29", "2024-03-01"]);
});

test("concurrent calls keep their own time zone", async () => {
  const at = (zone) => withTimeZone(zone, async () => {
    await new Promise((r) => setTimeout(r, 1));
    return localTime("2026-12-10T12:00:00Z");
  });
  assert.deepEqual(await Promise.all([at("Asia/Tokyo"), at("America/New_York")]), ["2026-12-10 21:00", "2026-12-10 07:00"]);
});

test("pickTimeZone skips missing and invalid names", () => {
  assert.equal(pickTimeZone(undefined, "", "Warsaw", "Asia/Tokyo"), "Asia/Tokyo");
  assert.equal(pickTimeZone(undefined), "UTC");
});
