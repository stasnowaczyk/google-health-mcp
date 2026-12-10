import { test } from "node:test";
import assert from "node:assert/strict";
import { assessReadiness } from "../src/core/readiness.js";

const hist = (v, n = 14) => Array.from({ length: n }, (_, i) => v + (i % 2 ? 1 : -1));

test("recovered when everything is in range", () => {
  const r = assessReadiness({ hrv: 60, hrvHistory: hist(58), rhr: 52, rhrHistory: hist(52), sleepMin: 470, sleepHistory: hist(460) });
  assert.equal(r.verdict, "hard_ok");
  assert.equal(r.confidence, "high");
});

test("easy when one signal is off", () => {
  const r = assessReadiness({ hrv: 60, hrvHistory: hist(58), rhr: 56, rhrHistory: hist(52), sleepMin: 470, sleepHistory: hist(460) });
  assert.equal(r.verdict, "easy");
  assert.equal(r.signals.resting_hr.status, "elevated");
});

test("rest when HRV is low and resting HR is up", () => {
  const r = assessReadiness({ hrv: 45, hrvHistory: hist(58), rhr: 57, rhrHistory: hist(52), sleepMin: 470, sleepHistory: hist(460) });
  assert.equal(r.verdict, "rest");
});

test("short sleep plus low HRV means rest", () => {
  const r = assessReadiness({ hrv: 45, hrvHistory: hist(58), rhr: 52, rhrHistory: hist(52), sleepMin: 330, sleepHistory: hist(460) });
  assert.equal(r.verdict, "rest");
  assert.equal(r.signals.sleep.status, "short");
});

test("unknown without a baseline", () => {
  const r = assessReadiness({ hrv: 60, hrvHistory: [58, 59], rhr: 52, rhrHistory: [], sleepMin: 470 });
  assert.equal(r.verdict, "unknown");
});
