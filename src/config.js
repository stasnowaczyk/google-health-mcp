// Shared constants for the Fitbit (Google Health API) MCP server.

export const APP_NAME = "fitbit-mcp";

export const API_BASE = "https://health.googleapis.com/v4/users/me";
export const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const TOKEN_URL = "https://oauth2.googleapis.com/token";
export const REVOKE_URL = "https://oauth2.googleapis.com/revoke";

// Local loopback redirect used once during setup. Must be added to the
// OAuth client's "Authorized redirect URIs" exactly as written here.
export const REDIRECT_PORT = 8765;
export const REDIRECT_URI = `http://localhost:${REDIRECT_PORT}/oauth/callback`;

// Read-only scopes only. The server never writes to your Google Health data.
export const SCOPES = [
  "https://www.googleapis.com/auth/googlehealth.sleep.readonly",
  "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly",
  "https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly",
];

// macOS Keychain item that holds client credentials + tokens.
export const KEYCHAIN_SERVICE = "fitbit-mcp";
export const KEYCHAIN_ACCOUNT = "google-health";

// Time zone used for "today" and for displaying times.
export const TIME_ZONE = process.env.FITBIT_MCP_TZ || "Europe/Warsaw";

export const CLAUDE_CONFIG_PATH = `${process.env.HOME}/Library/Application Support/Claude/claude_desktop_config.json`;
export const CLAUDE_SERVER_KEY = "fitbit";
