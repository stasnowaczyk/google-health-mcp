// Minimal macOS Keychain storage using the built-in `security` CLI.
// Everything (client id/secret, refresh + access token) lives in one
// generic-password item, so nothing sensitive is written to disk in plain text.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT } from "./config.js";

const run = promisify(execFile);

export async function loadSecrets() {
  try {
    const { stdout } = await run("security", [
      "find-generic-password",
      "-s", KEYCHAIN_SERVICE,
      "-a", KEYCHAIN_ACCOUNT,
      "-w",
    ]);
    return JSON.parse(stdout.trim());
  } catch {
    return null;
  }
}

export async function saveSecrets(data) {
  await run("security", [
    "add-generic-password",
    "-U", // update if it already exists
    "-s", KEYCHAIN_SERVICE,
    "-a", KEYCHAIN_ACCOUNT,
    "-l", "Fitbit MCP (Google Health API)",
    "-w", JSON.stringify(data),
  ]);
}

export async function deleteSecrets() {
  try {
    await run("security", ["delete-generic-password", "-s", KEYCHAIN_SERVICE, "-a", KEYCHAIN_ACCOUNT]);
    return true;
  } catch {
    return false;
  }
}
