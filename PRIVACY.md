# Privacy Policy

_Last updated: 10 December 2026_

Google Health MCP is open-source software that each user runs for themselves, either on their own computer or in their own Cloudflare account. This policy covers the software and any instance its operator runs for their own use.

## What data is accessed

With your consent, the software reads from the Google Health API: sleep, heart rate and heart rate variability, resting heart rate, oxygen saturation, breathing rate, activity (steps, distance, calories, active minutes, Active Zone Minutes), workouts and cardio fitness. It also reads your Google account email address to identify you. Access is **read-only**.

## How it is used

Data is fetched only when you, through Claude, ask for it, and is returned only to the Claude session you connected. It is not used for any other purpose, not sold, not shared with third parties and not used for advertising or to train models by this software.

## Storage

- No health data is stored. Responses are passed straight to Claude.
- The OAuth refresh token is stored encrypted: in the operator's Cloudflare Workers KV (remote mode) or the macOS Keychain (local mode). Short-lived access tokens are kept only in memory.
- Data you share with Claude is handled under [Anthropic's privacy policy](https://www.anthropic.com/legal/privacy).

## Your control

You can revoke access at any time at <https://myaccount.google.com/permissions>, by disconnecting the connector in Claude, or with `./health logout` (local mode). Revoking access makes the stored token useless.

## Google API Services User Data Policy

Use and transfer of information received from Google APIs adheres to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.

## Contact

Open an issue at <https://github.com/stasnowaczyk/google-health-mcp/issues>.
