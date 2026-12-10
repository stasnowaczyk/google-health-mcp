#!/usr/bin/env node
// npx entry point: `setup`, `status` and `logout` run the wizard; anything else starts the MCP server.
const cmd = process.argv[2];
const flags = { setup: [], status: ["--status"], logout: ["--logout"] };
if (cmd in flags) {
  process.argv = [process.argv[0], process.argv[1], ...flags[cmd], ...process.argv.slice(3)];
  await import("./setup.js");
} else {
  await import("./server.js");
}
