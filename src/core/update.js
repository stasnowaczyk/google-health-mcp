// Tells the user when a newer version exists, at most once a week.

const LATEST_VERSION_URL = "https://registry.npmjs.org/@stasnowaczyk/google-health-mcp/latest";
const UPDATE_STEPS_URL = "https://github.com/stasnowaczyk/google-health-mcp#updating";
const DAY = 86_400; // seconds

const isNewer = (a, b) => a.localeCompare(b, "en", { numeric: true }) > 0;

/**
 * Returns a function that resolves to the notice, or to undefined when there is nothing to say.
 * @param version the running version
 * @param store   remembers across restarts when to look again: isQuiet() and setQuiet(seconds)
 */
export function createUpdateNotice({ version, store }) {
  let nextLook = 0; // set before the first await, so parallel tool calls share one look
  return async () => {
    if (Date.now() < nextLook) return;
    nextLook = Date.now() + DAY * 1000;
    try {
      if (await store.isQuiet()) return;
      const res = await fetch(LATEST_VERSION_URL, { signal: AbortSignal.timeout(2000) });
      const latest = res.ok ? (await res.json()).version : version;
      const outdated = isNewer(latest, version);
      await store.setQuiet(outdated ? 7 * DAY : DAY);
      if (outdated) return `Google Health MCP ${latest} is available, this copy runs ${version}. Let the user know. Update steps: ${UPDATE_STEPS_URL}`;
    } catch {
      // A failed look must never affect the health answer. The next one is a day later.
    }
  };
}
