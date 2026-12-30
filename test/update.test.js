import { afterEach, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { createUpdateNotice } from "../src/core/update.js";

const DAY = 86_400_000;
let latest;
let quietUntil;

const store = {
  isQuiet: async () => Date.now() < quietUntil,
  setQuiet: async (seconds) => (quietUntil = Date.now() + seconds * 1000),
};
const start = (version) => createUpdateNotice({ version, store });

beforeEach(() => {
  quietUntil = 0;
  mock.timers.enable({ apis: ["Date"], now: DAY });
  mock.method(globalThis, "fetch", async () => latest());
});
afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
});

test("a newer version is mentioned once a week, also after a restart and in parallel calls", async () => {
  latest = () => Response.json({ version: "1.10.0" });
  const notice = start("1.9.3");
  const [first, second] = await Promise.all([notice(), notice()]);
  assert.match(first, /1\.10\.0 is available, this copy runs 1\.9\.3/);
  assert.equal(second, undefined);

  mock.timers.tick(6 * DAY);
  assert.equal(await notice(), undefined);
  assert.equal(await start("1.9.3")(), undefined);

  mock.timers.tick(DAY);
  assert.match(await notice(), /1\.10\.0/);
});

test("the current version gets no notice, and a release is noticed a day later", async () => {
  latest = () => Response.json({ version: "1.9.3" });
  const notice = start("1.9.3");
  assert.equal(await notice(), undefined);

  latest = () => Response.json({ version: "1.9.4" });
  assert.equal(await notice(), undefined);
  mock.timers.tick(DAY);
  assert.match(await notice(), /1\.9\.4/);
});

test("nothing is said when npm fails or the store cannot remember the notice", async () => {
  latest = () => { throw new Error("offline"); };
  assert.equal(await start("1.0.0")(), undefined);
  latest = () => new Response("busy", { status: 503 });
  assert.equal(await start("1.0.0")(), undefined);

  latest = () => Response.json({ version: "2.0.0" });
  quietUntil = 0;
  const broken = { ...store, setQuiet: async () => { throw new Error("read-only"); } };
  assert.equal(await createUpdateNotice({ version: "1.0.0", store: broken })(), undefined);
});
