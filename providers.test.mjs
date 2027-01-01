// External payment and email providers are intentionally disabled.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

const origin = "http://127.0.0.1:4398";
if (process.argv[2] === "fixture") {
  assert.equal(process.env.TEST_MODE, "yes");
  assert.equal(process.env.MONGODB_URI, undefined);
  const interval = globalThis.setInterval;
  globalThis.setInterval = (fn, delay, ...args) =>
    interval(fn, delay === 60000 ? 150 : delay, ...args);
  await import("./server.mjs");
} else {
  const password = randomUUID();
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "fixture"], {
    env: {
      SystemRoot: process.env.SystemRoot,
      TEST_MODE: "yes",
      DATA_DIR: "data/test-" + randomUUID(),
      PUBLIC_URL: origin,
      PORT: "4398",
      ADMIN_EMAIL: "admin@example.test",
      ADMIN_PASSWORD: password,
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  try {
    await Promise.race([
      once(child.stdout, "data"),
      once(child, "exit").then(() => { throw Error("Fixture stopped"); }),
    ]);
    async function send(action, fields = {}, cookie = "") {
      return fetch(origin + "/api", {
        method: "POST",
        headers: { cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...fields }),
      });
    }
    const publicStateResponse = await send("state");
    const publicState = await publicStateResponse.json();
    assert.equal(publicState.payments, false);
    assert.equal(publicState.channels.email, undefined);
    const loginResponse = await send("login", { email: "admin@example.test", password });
    assert.equal(loginResponse.ok, true);
    const cookie = loginResponse.headers.get("set-cookie").split(";")[0];
    const adminState = await (await send("state", {}, cookie)).json();
    assert.equal(adminState.integrations.Stripe, undefined);
    assert.equal(adminState.integrations.Email, undefined);
    console.log("Card checkout and email notifications are disabled");
  } finally {
    child.kill();
  }
}
