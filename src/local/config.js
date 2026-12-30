// Shared constants for the local Google Health MCP server.

import { pickTimeZone } from "../core/dates.js";

export const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const TOKEN_URL = "https://oauth2.googleapis.com/token";
export const REVOKE_URL = "https://oauth2.googleapis.com/revoke";

// Local loopback redirect used once during setup. Must be added to the
// OAuth client's "Authorized redirect URIs" exactly as written here.
export const REDIRECT_PORT = 8765;
export const REDIRECT_URI = `http://localhost:${REDIRECT_PORT}/oauth/callback`;

// macOS Keychain item that holds client credentials + tokens.
export const KEYCHAIN_SERVICE = "google-health-mcp";
export const KEYCHAIN_ACCOUNT = "google-health";

// Time zone used for "today" and for displaying times.
export const TIME_ZONE = pickTimeZone(process.env.GOOGLE_HEALTH_MCP_TZ, Intl.DateTimeFormat().resolvedOptions().timeZone);

export const CLAUDE_CONFIG_PATH = `${process.env.HOME}/Library/Application Support/Claude/claude_desktop_config.json`;
// Holds the time until which the server does not look for a newer version.
export const UPDATE_QUIET_PATH = `${process.env.HOME}/Library/Caches/google-health-mcp/update-quiet-until`;

export const CLAUDE_SERVER_KEY = "google-health";
