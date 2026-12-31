// Remote Google Health MCP server on Cloudflare Workers.
//
// Claude (web, mobile, desktop) connects to https://<worker>/mcp. The Worker
// is its own OAuth server for Claude and signs you in with Google upstream:
// your Google refresh token lives only inside the encrypted grant that the
// OAuth provider stores in KV, and is decrypted per request.

import { env as workerEnv } from "cloudflare:workers";
import OAuthProvider from "@cloudflare/workers-oauth-provider";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler, getMcpAuthContext } from "agents/mcp";

import { createClient } from "../core/client.js";
import { pickTimeZone } from "../core/dates.js";
import { registerTools } from "../core/tools.js";
import { createUpdateNotice } from "../core/update.js";
import { GoogleHandler } from "./google-handler.js";
import { refreshGoogleToken } from "./google.js";
import { serveRootAddress } from "./root-address.js";

const VERSION = "1.6.0"; // x-release-please-version
const REAUTH_HINT = "Reconnect the Google Health connector in Claude (https://claude.ai/customize/connectors → Google Health → Disconnect, then Connect)";

// Google access tokens cached for the life of this isolate (never persisted). Keyed by
// refresh token, so signing in again to grant more permissions takes effect at once.
const tokenCache = new Map();

async function googleAccessToken(props, forceRefresh) {
  const hit = tokenCache.get(props.refreshToken);
  if (hit && !forceRefresh && hit.expiresAt - Date.now() > 120_000) return hit.accessToken;
  const fresh = await refreshGoogleToken(workerEnv, props.refreshToken, REAUTH_HINT);
  tokenCache.set(props.refreshToken, fresh);
  return fresh.accessToken;
}

const QUIET_KEY = "update-notice:quiet";
const updateNotice = createUpdateNotice({
  version: VERSION,
  store: {
    isQuiet: () => workerEnv.OAUTH_KV.get(QUIET_KEY),
    setQuiet: (seconds) => workerEnv.OAUTH_KV.put(QUIET_KEY, "1", { expirationTtl: seconds }),
  },
});

function createServer() {
  const props = getMcpAuthContext()?.props;
  if (!props?.refreshToken) throw new Error("Not authenticated");

  const server = new McpServer({ name: "google-health", version: VERSION });
  registerTools(server, {
    client: createClient({ getAccessToken: ({ forceRefresh }) => googleAccessToken(props, forceRefresh), reauthHint: REAUTH_HINT }),
    timeZone: pickTimeZone(workerEnv.TIME_ZONE, props.timeZone),
    updateNotice,
    connectionInfo: async () => ({
      mode: "remote",
      account: props.email,
      version: VERSION,
      ...(props.missingScopes?.length ? { missing_permissions: props.missingScopes, fix: `${REAUTH_HINT} and tick every permission.` } : {}),
    }),
  });
  return server;
}

const mcpHandler = createMcpHandler(createServer);

// The provider needs this Worker's public /mcp URL. Build it from the first
// request so a fresh deploy works without editing any configuration.
let provider;
function getProvider(request) {
  provider ||= new OAuthProvider({
    apiRoute: "/mcp",
    apiHandler: { fetch: (req, env, ctx) => mcpHandler(req, env, ctx) },
    defaultHandler: GoogleHandler,
    authorizeEndpoint: "/authorize",
    tokenEndpoint: "/token",
    clientRegistrationEndpoint: "/register",
    resourceMetadata: { resource: new URL("/mcp", request.url).href },
    accessTokenTTL: 3600,
  });
  return provider;
}

export default {
  fetch(request, env, ctx) {
    return serveRootAddress(request, (req) => getProvider(req).fetch(req, env, ctx));
  },
};
