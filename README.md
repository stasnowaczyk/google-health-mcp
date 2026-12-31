# Google Health MCP

[![Tests](https://github.com/stasnowaczyk/google-health-mcp/actions/workflows/test.yml/badge.svg)](https://github.com/stasnowaczyk/google-health-mcp/actions/workflows/test.yml)
[![npm](https://img.shields.io/npm/v/@stasnowaczyk/google-health-mcp?logo=npm&color=cb3837)](https://www.npmjs.com/package/@stasnowaczyk/google-health-mcp)
[![Glama score](https://glama.ai/mcp/servers/stasnowaczyk/google-health-mcp/badges/score.svg)](https://glama.ai/mcp/servers/stasnowaczyk/google-health-mcp)

**Ask Claude about your sleep, HRV and workouts, from your phone.**

Gives Claude read-only access to your **Google Health** data: Fitbit, Pixel Watch and anything else that syncs to the Google Health app. You run your own free copy, so your data goes from Google to your server to Claude and nowhere else.

<p align="center"><img src="docs/demo.svg" alt="Animated demo: Claude answers &quot;How was my week?&quot; in plain text, using sleep, HRV, resting heart rate and steps from Google Health" width="640"></p>

- "How did I sleep last night? Am I recovered enough for a hard workout?"
- "Show my HRV and resting heart rate for the last 2 weeks."
- "Plot my heart rate during yesterday's run in 5-minute windows."

🇵🇱 [Instrukcja po polsku](docs/SETUP.pl.md)

## Setup

Works in Claude on iOS, Android, web and desktop. You need a Google account that is signed in to the Fitbit / Google Health phone app, plus free GitHub and Cloudflare accounts. No terminal. Only using Claude Desktop on a Mac? The [local version](#local-version-claude-desktop-on-a-mac) skips GitHub and Cloudflare.

**1. Create your Google key.** Open Google's [personal app page](https://console.cloud.google.com/auth/overview/personal).

   > **Check the account at the top right first.** It must be the Google account your Fitbit / Google Health phone app uses. The key works only for the account that creates it.

   Fill the page in like this and click *Continue*:
   - **Select project:** keep *Create a new project*
   - **Application type:** *Web application*
   - **Name:** keep the suggested one, only you see it
   - **Authorised JavaScript origins:** leave empty
   - **Authorised redirect URIs:** add `http://localhost:8765/oauth/callback`
   - **Use this client for an AI-powered agent:** tick it, Google asks for this for MCP servers
   - **Google API services user data policy:** read it and tick to agree

   Save the **Client ID** and **Client secret** now (or download the JSON): Google shows the secret only once.

**2. Turn on the Google Health API.** Open the [API page](https://console.cloud.google.com/apis/library/health.googleapis.com), check that the project from step 1 (`personal-mode-app`) is selected at the top, and click **Enable**.

**3. Deploy your server.** Click the button, sign in, choose your GitHub account and paste the Client ID and Client secret.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/stasnowaczyk/google-health-mcp)

   > **No GitHub account in the list?** Choose *New GitHub connection* and approve it on GitHub. If you land on a *Select a repository* page, leave it, come back here and click the button again.

**4. Open your new server's address** (`https://….workers.dev`). It shows two addresses to copy:
   - the redirect URI: add it to your [Google client](https://console.cloud.google.com/auth/clients) and click **Save**,
   - the connector URL: in Claude on the web or desktop, open [Connectors](https://claude.ai/customize/connectors), choose **Add → Add custom connector** and paste it. It then works in the phone app too. Claude's free plan allows one custom connector.

**5. Click Connect**, sign in with Google and tick **every** permission.

Now ask Claude how you slept.

<details>
<summary><b>Sharing one server with family</b>, or no personal app page in your account</summary>

A personal app only lets in the Google account that created it. For more people, set up a regular app instead of step 1:

1. [Create a project](https://console.cloud.google.com/projectcreate), then open the [consent screen](https://console.cloud.google.com/auth/overview) → *Get started*. App name `Health MCP for Google Health` (Google rejects names that start with its product names), audience **External**.
2. On [Branding](https://console.cloud.google.com/auth/branding), set the homepage to this repository and the privacy policy to [`PRIVACY.md`](PRIVACY.md). Do not upload a logo: it forces a review.
3. On [Audience](https://console.cloud.google.com/auth/audience), click **Publish app**. Otherwise Google signs everyone out every 7 days. Ignore "Your app requires verification": up to 100 people can use it without.
4. [Create a client](https://console.cloud.google.com/auth/clients/create) of type **Web application** with the redirect URI and AI-powered agent box from step 1, then continue with step 2.

When signing in, Google shows "Google hasn't verified this app". Click *Advanced → Go to …*. To choose who can sign in, add the secret `ALLOWED_EMAILS` (comma-separated) to your Worker under *Settings → Variables and Secrets*.

</details>

<details>
<summary><b>Deploy or update from the command line</b></summary>

To update, run this again: secrets and sign-ins are kept. If you renamed your Worker, add `-- --name your-worker` to the last command.

```bash
git clone https://github.com/stasnowaczyk/google-health-mcp && cd google-health-mcp
npm install
npx wrangler login
npm run deploy
```

The first time, also run `npx wrangler secret put GOOGLE_CLIENT_ID` and `npx wrangler secret put GOOGLE_CLIENT_SECRET`.

</details>

### Local version (Claude Desktop on a Mac)

Do steps 1 and 2 above. Then download [`google-health-mcp.mcpb`](https://github.com/stasnowaczyk/google-health-mcp/releases/latest/download/google-health-mcp.mcpb), double-click it and paste the Client ID and Client secret. Your first question opens the Google sign-in: tick every permission, then ask again.

<details>
<summary><b>Install from the terminal instead</b> (Node.js 20+)</summary>

```bash
npx -y @stasnowaczyk/google-health-mcp setup ~/Downloads/client_secret_*.json
```

Then quit Claude Desktop (⌘Q) and reopen it. The same command with `status` checks the connection and with `logout` revokes access.

</details>

## Updating

Your copy does not update itself. When a newer version is out, Claude tells you, at most once a week.

**The first time**, connect your server to a fork of this repository:

1. [Fork this repository](https://github.com/stasnowaczyk/google-health-mcp/fork).
2. In the [Cloudflare dashboard](https://dash.cloudflare.com/?to=/:account/workers-and-pages), open your Worker, go to **Settings → Builds** and click **Disconnect**. Then click **Connect** and choose your fork and the `main` branch. The form may suggest your old repository, so change it.
3. Start the first build with a commit: open your fork on GitHub, click **Add file → Create new file**, name it `start.txt`, type anything and click **Commit changes**. The new version is live in a few minutes.
4. Coming from a version before 1.5.2? Disconnect the connector in Claude and connect it again, so your time zone is detected.

**Every time after that**, open your fork on GitHub and click **Sync fork → Update branch**. Cloudflare deploys it in a few minutes.

To see your version, ask Claude to check your Google Health connection. If your Worker has another name, Cloudflare may open a pull request in your fork to change it. You can ignore it.

**Local version:** download the [latest extension](https://github.com/stasnowaczyk/google-health-mcp/releases/latest/download/google-health-mcp.mcpb) and double-click it. If you installed from the terminal, quit Claude Desktop (⌘Q) and reopen it.

## Troubleshooting

| Problem | Fix |
|---|---|
| `redirect_uri_mismatch` | The redirect URI in your Google client must match exactly. A new one can take 5+ minutes to work. |
| `invalid_client` | The Client ID or secret in Cloudflare is wrong. Get them from your [Google client](https://console.cloud.google.com/auth/clients) (add a new secret if you no longer have the old one) and replace them in your Worker under *Settings → Variables and Secrets*. |
| "The Google Health API is not enabled" | Do step 2, with the right project selected. |
| "not linked to Google Health" | Use the Google account your Fitbit / Google Health phone app is signed in to. If you made the key with a different account, repeat step 1 with the right one. |
| "old Fitbit account" | Sign out of the Fitbit / Google Health phone app and sign in again with *Continue with Google*. |
| "Missing permission" | Disconnect the connector in Claude, connect again and tick every box. |
| "access expired or was revoked" | Reconnect the connector (local: run `setup` again). If it happens every 7 days, your Google app is still in *Testing*: publish it. |
| `client_user_mismatch` | A personal Google app only works for the account that created it. Connect again and pick that account. |
| Deploy fails: no `workers.dev` subdomain | New Cloudflare accounts have none. In the dashboard, deploy *Workers & Pages → Create → Hello World* once, delete it and try again. |
| Today's data is missing | Sync your device in the phone app. |
| Times are off | Your time zone is detected when you connect. Reconnect, or add the secret `TIME_ZONE` with an [IANA name](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones). |

Still stuck? [Open an issue](https://github.com/stasnowaczyk/google-health-mcp/issues/new/choose).

## What it can read

Sleep, HRV, heart rate, SpO₂, breathing, temperature, activity, workouts and GPS routes, VO₂ max, weight, food and water, blood glucose, ECG and mindfulness. You only get what your device and apps record. Two ready-made prompts, *Daily check-in* and *Weekly review*, are in Claude's **+** menu.

<details>
<summary><b>All 20 tools</b></summary>

| Tool | What it returns |
|---|---|
| `health_daily_overview` | One-call recovery snapshot: sleep, HRV and resting HR (with 7-day baseline), SpO2, breathing rate, steps, Active Zone Minutes |
| `health_readiness` | Training call for today (train hard, easy or rest) from HRV and resting HR against your 28-day baseline and last night's sleep, with reasons |
| `health_sleep` | Bed/wake times, time asleep, efficiency, light/deep/REM minutes and %, awakenings, optional stage timeline |
| `health_hrv` | Nightly HRV (RMSSD), deep-sleep RMSSD, non-REM heart rate |
| `health_resting_heart_rate` | Daily resting heart rate |
| `health_spo2_and_breathing` | Nightly SpO2 (avg/low/high) and breathing rate |
| `health_activity` | Steps, distance, floors, elevation gain, Active Zone Minutes, active minutes by intensity, sedentary time, active and total calories |
| `health_heart_rate_zones` | Minutes per day in fat-burn / cardio / peak zones |
| `health_heart_rate_intraday` | Heart rate through a day in fixed windows (avg/min/max) |
| `health_workouts` | Exercise sessions: type, duration, distance, avg HR, pace, HR zones, cadence |
| `health_vo2max` | Cardio fitness score (VO2 max) with fitness level, individual readings and per-run VO2 max |
| `health_workout_route` | GPS route of a workout: start/end, distance, elevation gain, map bounds and track points |
| `health_body` | Weight, body fat %, height and BMI (smart scale or logged values) |
| `health_temperature` | Nightly skin temperature variation from your baseline, core body temperature readings |
| `health_nutrition_and_hydration` | Logged food and water: daily calories, macros and water, optionally each meal |
| `health_blood_glucose` | Blood glucose readings (mg/dL and mmol/L) with meal timing |
| `health_heart_rhythm` | ECG results and irregular rhythm notifications (device-reported, not a diagnosis) |
| `health_mindfulness` | Mindfulness and meditation sessions |
| `health_raw_data` | Advanced: raw records of any of 36 Google Health data types, for anything the tools above do not cover |
| `health_connection_status` | Connection check |

</details>

## Privacy

- Read-only: it cannot change anything in your Google account.
- No health data is stored, and there are no analytics. The only extra request asks npm for the latest version number, about once a day.
- Your Google sign-in token is encrypted in your own Cloudflare account, or kept in the macOS Keychain.

Details in [PRIVACY.md](PRIVACY.md).

## How it works

<p align="center"><img src="docs/architecture.svg" alt="Architecture: Claude calls your Cloudflare Worker over MCP; the Worker stores encrypted grants in Workers KV, signs in once with Google OAuth and reads the Google Health API, which receives data synced from your Fitbit or Pixel Watch. Optional local mode runs a Node.js server for Claude Desktop with tokens in the macOS Keychain." width="100%"></p>

<details>
<summary><b>Request flow</b>: connecting once, then every question</summary>

```mermaid
sequenceDiagram
    autonumber
    actor you as You
    participant claude as Claude
    participant worker as Worker
    participant oauth as Google OAuth
    participant api as Google Health API

    Note over you,oauth: Once, when you add the connector
    claude->>worker: Register client, open /authorize
    worker->>you: Approval page
    you->>oauth: Sign in, grant read-only scopes
    oauth->>worker: /callback with authorization code
    worker->>oauth: Exchange code for refresh token
    worker->>worker: Check ALLOWED_EMAILS, store encrypted grant in KV
    worker->>claude: MCP access token

    Note over claude,api: Every question
    claude->>worker: tools/call health_sleep (bearer token)
    worker->>oauth: Refresh token → 1 h access token (cached)
    worker->>api: GET dataTypes/sleep/dataPoints
    api->>worker: Raw JSON
    worker->>claude: Compact summary
```

</details>

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md) for the code layout, local setup and pull requests.

## License

MIT, provided as is with no warranty (see [LICENSE](LICENSE)).

**Disclaimer.** This is an independent, unofficial project. It is not affiliated with, endorsed by or sponsored by Google, Fitbit or Anthropic. Google, Google Health, Fitbit and Pixel are trademarks of Google LLC; Claude is a trademark of Anthropic. The names are used only to describe what the software works with.

It is **not a medical device** and gives no medical advice. When you deploy it, you create your own Google Cloud app and are responsible for following the [Google Health API Developer Terms](https://developers.google.com/health/policies/health-api-developer-terms-and-conditions) and [User Data Policy](https://developers.google.com/health/policies/health-api-developer-user-data-policy). It is designed for reading your own data; do not use it to collect other people's data, for research, or in a clinical setting. `src/remote/consent.js` is adapted from [Cloudflare's MCP demos](https://github.com/cloudflare/ai) (MIT).
