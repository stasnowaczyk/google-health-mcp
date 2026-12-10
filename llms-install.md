# Installing Google Health MCP (instructions for AI agents)

Read-only MCP server for the user's Fitbit / Pixel Watch data via the Google Health API. Local mode runs on **macOS** (tokens live in the macOS Keychain) and needs **Node.js 20+**.

## 1. The user creates a Google OAuth client (manual, about 10 minutes)

This step needs the user in a browser; you cannot do it for them. Point them to [Step 1 of the README](README.md#step-1-google-cloud-needed-for-both). In short:

1. Create a Google Cloud project and enable the Google Health API (`health.googleapis.com`).
2. Configure the OAuth consent screen (External), add their Gmail as a test user and add the eight `googlehealth.*.readonly` scopes.
3. Create an OAuth client of type **Web application** with the redirect URI `http://localhost:8765/oauth/callback`, and download its JSON file.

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

No environment variables are required. Optional: `GOOGLE_HEALTH_MCP_TZ` (IANA time zone, e.g. `Europe/Warsaw`).

## 4. Verify

Call the `health_connection_status` tool. `"connected": true` means it works. If it reports that Google Health is not connected, repeat step 2.
