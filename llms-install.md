# Installing Google Health MCP (instructions for AI agents)

Read-only MCP server for the user's Fitbit / Pixel Watch data via the Google Health API. Local mode runs on **macOS** (tokens live in the macOS Keychain) and needs **Node.js 20+**.

## 1. The user creates a Google OAuth client (manual, a few minutes)

This step needs the user in a browser; you cannot do it for them. Point them to [Setup in the README](README.md#setup), steps 1 and 2. In short:

1. Open <https://console.cloud.google.com/auth/overview/personal> while signed in to the Google account that the Fitbit / Google Health phone app uses (the client only works for the account that creates it), keep *Create a new project*, choose **Web application**, add the redirect URI `http://localhost:8765/oauth/callback` (leave JavaScript origins empty), tick *Use this client for an AI-powered agent*, let the user read and accept the data policy, click *Continue* and download the JSON file.
2. Enable the Google Health API (`health.googleapis.com`) in the project that step created.

Ask the user for the path of the downloaded JSON file (usually `~/Downloads/client_secret_….json`).

## 2. Connect the account

Run in a terminal (the user must finish the Google sign-in in the browser window that opens):

```bash
npx -y @stasnowaczyk/google-health-mcp setup <path-to-client_secret.json>
```

Check it with `npx -y @stasnowaczyk/google-health-mcp status`.

## 3. MCP client configuration

```json
{
  "mcpServers": {
    "google-health": {
      "command": "npx",
      "args": ["-y", "@stasnowaczyk/google-health-mcp"]
    }
  }
}
```

No environment variables are required. Optional: `GOOGLE_HEALTH_MCP_TZ` (IANA time zone, e.g. `America/New_York`; default: the computer's).

## 4. Verify

Call the `health_connection_status` tool. `"connected": true` means it works. If it reports that Google Health is not connected, repeat step 2.

## 5. Updating

`npx` fetches the latest version when the MCP client restarts. A tool answer may say that a newer version is available, at most once a week. For the Cloudflare version, follow [Updating in the README](README.md#updating).
