#!/usr/bin/env node
// Local MCP server (stdio) for Claude Desktop: tokens come from the macOS Keychain.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import { createClient } from "../core/client.js";
import { setTimeZone } from "../core/dates.js";
import { registerTools } from "../core/tools.js";
import { getAccessToken, REAUTH_HINT } from "./auth.js";
import { loadSecrets } from "./keychain.js";
import { TIME_ZONE } from "./config.js";

setTimeZone(TIME_ZONE);

const server = new McpServer({ name: "google-health", version: "1.0.0" });
registerTools(server, {
  client: createClient({ getAccessToken, reauthHint: REAUTH_HINT }),
  z,
  connectionInfo: async () => {
    const s = await loadSecrets();
    return { mode: "local", connected_at: s?.connectedAt, ...(s?.refreshToken ? {} : { fix: REAUTH_HINT }) };
  },
});

await server.connect(new StdioServerTransport());
