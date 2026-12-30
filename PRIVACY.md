# Privacy Policy

_Last updated: 30 December 2026_

Google Health MCP is open-source software that each user runs for themselves, either on their own computer or in their own Cloudflare account. This policy covers the software and any instance its operator runs for their own use.

## What data is accessed

With your consent, the software reads from the Google Health API: sleep, heart rate and heart rate variability, resting heart rate, oxygen saturation, breathing rate, activity (steps, distance, floors, calories, active and sedentary minutes, Active Zone Minutes), workouts and their GPS routes, cardio fitness, body measurements (weight, body fat, height), skin and body temperature, logged food and water, blood glucose, ECG results, irregular rhythm notifications and mindfulness sessions. GPS routes are read only when you ask for a specific workout's route. It also reads your Google account email address to identify you. Access is **read-only**.

## How it is used

Data is fetched only when you, through Claude, ask for it, and is sent only to the Claude session you connected. That transfer to Anthropic (the provider of Claude) is the purpose of the software and happens only with your consent, given when you approve the connection and sign in with Google. The data is not used for any other purpose, not sold, not shared with anyone else, and not used for advertising, credit or lending decisions, or to train models by this software. No person reads your data.

To tell you about updates, the software asks the npm registry for its latest version number, at most about once a day. The request contains no health or account data. Like any web request, it shows npm the address of the server or computer that sends it.

## Storage

- No health data is stored. Responses are passed straight to Claude.
- The OAuth refresh token is stored encrypted: in the operator's Cloudflare Workers KV (remote mode) or the macOS Keychain (local mode). Short-lived access tokens are kept in memory (remote mode) or next to the refresh token in the Keychain (local mode).
- Data you share with Claude is handled under [Anthropic's privacy policy](https://www.anthropic.com/legal/privacy).

## Your control

When you revoke access or delete your Google account, the stored token stops working and no health data remains, because none is stored.

You can revoke access at any time at <https://myaccount.google.com/permissions>, by disconnecting the connector in Claude, or with `npx -y @stasnowaczyk/google-health-mcp logout` (local mode). Revoking access makes the stored token useless.

## Google API Services User Data Policy

Use and transfer of information received from Google APIs adheres to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements, and to the [Google Health API Developer and User Data Policy](https://developers.google.com/health/policies/health-api-developer-user-data-policy).

## Not medical advice

The software only relays data your device recorded. It is not a medical device and does not diagnose, treat or prevent any condition. Talk to a doctor about health decisions.

## Contact

Open an issue at <https://github.com/stasnowaczyk/google-health-mcp/issues>.
