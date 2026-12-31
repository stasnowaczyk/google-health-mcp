# Changelog

## [1.6.0](https://github.com/stasnowaczyk/google-health-mcp/compare/v1.5.3...v1.6.0) (2026-12-31)


### Features

* link to help and a bug report from the server's home page ([#32](https://github.com/stasnowaczyk/google-health-mcp/issues/32)) ([9ae1a12](https://github.com/stasnowaczyk/google-health-mcp/commit/9ae1a1290b05699f7f35fc2b8c18cd2ed60dcac6))
* tell people when a newer version is available ([#29](https://github.com/stasnowaczyk/google-health-mcp/issues/29)) ([1e29975](https://github.com/stasnowaczyk/google-health-mcp/commit/1e29975ced0d75576c8f184c87a2b8ff43a86727))


### Bug Fixes

* clearer server setup and Google account choice ([#30](https://github.com/stasnowaczyk/google-health-mcp/issues/30)) ([335f527](https://github.com/stasnowaczyk/google-health-mcp/commit/335f52772439c50e00ad36d1fc6d22eb48d27dab))
* clearer setup steps and error messages for newcomers ([#33](https://github.com/stasnowaczyk/google-health-mcp/issues/33)) ([903014b](https://github.com/stasnowaczyk/google-health-mcp/commit/903014b527a8b3fb0eeb86159dde9f28906374b2))

## [1.5.3](https://github.com/stasnowaczyk/google-health-mcp/compare/v1.5.2...v1.5.3) (2026-12-30)


### Performance

* smaller, faster tool responses and leaner code ([#24](https://github.com/stasnowaczyk/google-health-mcp/issues/24)) ([1e43d57](https://github.com/stasnowaczyk/google-health-mcp/commit/1e43d57377c9006427e456a73b83b650d0ade6b2))

## [1.5.2](https://github.com/stasnowaczyk/google-health-mcp/compare/v1.5.1...v1.5.2) (2026-12-30)


### Bug Fixes

* first-run sign-in, time zone and permission problems ([#22](https://github.com/stasnowaczyk/google-health-mcp/issues/22)) ([745e211](https://github.com/stasnowaczyk/google-health-mcp/commit/745e21108beb1230045d8d9527c13e915f8371e4))
* make ECG, irregular rhythm, mindfulness and GPS route tools work ([#23](https://github.com/stasnowaczyk/google-health-mcp/issues/23)) ([56517a5](https://github.com/stasnowaczyk/google-health-mcp/commit/56517a5f4930b6f54e0899dcf7111c6f5a83447e))

## [1.5.1](https://github.com/stasnowaczyk/google-health-mcp/compare/v1.5.0...v1.5.1) (2026-12-30)


### Bug Fixes

* **auth:** refresh expired access tokens after transient API failures ([#18](https://github.com/stasnowaczyk/google-health-mcp/issues/18)) ([52a103f](https://github.com/stasnowaczyk/google-health-mcp/commit/52a103fc8d722d97b88a1e4d0d0d5f7f50825544))

## [1.5.0](https://github.com/stasnowaczyk/google-health-mcp/compare/v1.4.0...v1.5.0) (2026-12-23)


### Features

* new prompts Daily check-in and Weekly review, shown in Claude's prompt menu ([0525b96](https://github.com/stasnowaczyk/google-health-mcp/commit/0525b96e141e63a5483bb1d68c2eade0a5e2e064))
* new tool health_readiness, a training call for the day (train hard, easy or rest) from HRV and resting heart rate against your own 28-day baseline and last night's sleep, with plain-language reasons ([0525b96](https://github.com/stasnowaczyk/google-health-mcp/commit/0525b96e141e63a5483bb1d68c2eade0a5e2e064))


### Bug Fixes

* **dates:** reject invalid calendar dates before resolving ranges ([#16](https://github.com/stasnowaczyk/google-health-mcp/issues/16)) ([8262e32](https://github.com/stasnowaczyk/google-health-mcp/commit/8262e3244953958780b5a8b44f1551687e313a3a))
* **heart-rate:** start the day at the right hour when the clocks change ([3f94bb8](https://github.com/stasnowaczyk/google-health-mcp/commit/3f94bb886a5f41e5994685b43fbda297f3835cbb))
* **overview:** report failed activity requests instead of showing no data ([3f94bb8](https://github.com/stasnowaczyk/google-health-mcp/commit/3f94bb886a5f41e5994685b43fbda297f3835cbb))
* **raw-data:** return the latest records and say when some were left out ([3f94bb8](https://github.com/stasnowaczyk/google-health-mcp/commit/3f94bb886a5f41e5994685b43fbda297f3835cbb))
* **readiness:** only clear hard training when HRV, resting heart rate and sleep are all known ([3f94bb8](https://github.com/stasnowaczyk/google-health-mcp/commit/3f94bb886a5f41e5994685b43fbda297f3835cbb))
* **route:** leave out elevation gain when the track has no altitude ([3f94bb8](https://github.com/stasnowaczyk/google-health-mcp/commit/3f94bb886a5f41e5994685b43fbda297f3835cbb))
* **sleep:** exclude missing measurements from sleep averages ([#14](https://github.com/stasnowaczyk/google-health-mcp/issues/14)) ([e67a174](https://github.com/stasnowaczyk/google-health-mcp/commit/e67a17491dca5603071c67ffb30e6c6c52c84fd7))
* **sleep:** keep naps out of sleep averages and readiness ([3f94bb8](https://github.com/stasnowaczyk/google-health-mcp/commit/3f94bb886a5f41e5994685b43fbda297f3835cbb))

## 1.4.0 (2026-12-10)

- One-click install for Claude Desktop on macOS: download `google-health-mcp.mcpb` from the latest release and double-click it. Paste your OAuth Client ID and Secret, and the first question opens the Google sign-in page in your browser.
- Animated demo at the top of the README.

## 1.3.1 (2026-12-10)

- Clearer descriptions for six tools (activity, heart rate zones, VO2 max, temperature, blood glucose, mindfulness): when to use each one and its default date range.
- Setup hints and errors now show the npx command instead of the old `./health setup`.

## 1.3.0 (2026-12-10)

- Published to npm as `@stasnowaczyk/google-health-mcp`: local mode now installs with `npx -y @stasnowaczyk/google-health-mcp setup`, no clone needed.
- Listed in the official MCP Registry as `io.github.stasnowaczyk/google-health-mcp`.
- Project page: https://stasnowaczyk.github.io/google-health-mcp/

## 1.2.0 (2026-12-10)

- New tool `health_workout_route`: GPS route of a workout (distance, elevation gain, bounds, track points) via the TCX export.
- `health_workouts` shows whether GPS was recorded.
- New read-only scope: `googlehealth.location.readonly`. Existing users: add it in Google Cloud and reconnect.

## 1.1.0 (2026-12-10)

- New tools: `health_body` (weight, body fat, height, BMI), `health_temperature` (nightly skin temperature, core temperature), `health_nutrition_and_hydration`, `health_blood_glucose`, `health_heart_rhythm` (ECG, irregular rhythm notifications), `health_mindfulness`, and `health_raw_data` for any of 36 data types.
- `health_activity` adds floors, elevation gain, sedentary time and active calories.
- `health_vo2max` adds individual readings and per-run VO2 max.
- New read-only scopes: nutrition, ECG, irregular rhythm notifications, mindfulness. Existing users: add them in Google Cloud and reconnect.

## 1.0.0 (2026-12-10)

First public release.

- Remote mode: Cloudflare Worker with OAuth, works in Claude web, mobile and desktop. One-click deploy.
- Local mode: Claude Desktop on macOS, tokens in the Keychain.
- 11 read-only tools on the Google Health API: daily overview, sleep, HRV, resting heart rate, SpO2 and breathing rate, activity, heart-rate zones, intraday heart rate, workouts, VO2 max, connection status.
- English README, Polish setup guide, privacy policy.
