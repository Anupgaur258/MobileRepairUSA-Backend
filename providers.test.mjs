// Disposable process only. All external requests are replaced before the server loads.
import Stripe from "stripe";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
const origin = "http://127.0.0.1:4398";
if (process.argv[2] === "fixture") {
  assert.equal(process.env.TEST_MODE, "yes");
  assert.equal(process.env.MONGODB_URI, undefined);
  const local = new Stripe("fixture");
  const sessions = Object.getPrototypeOf(local.checkout.sessions);
  sessions.create = async (data) => {
    assert.equal(data.line_items[0].price_data.unit_amount, 2500);
    return { id: "cs_local", url: origin + "/checkout" };
  };
  sessions.retrieve = async (id) => ({
    id,
    payment_status: "paid",
    currency: "usd",
    amount_total: 2500,
    payment_intent: "pi_local",
  });
  Object.getPrototypeOf(local.refunds).create = async ({ payment_intent }) => {
    assert.equal(payment_intent, "pi_local");
    return { status: "succeeded", id: "re_local" };
  };
  globalThis.fetch = async (url) => {
    if(url.startsWith("https://verify.twilio.com/"))return Response.json({status:"approved"});
    if (url === "https://api.resend.com/emails")
      return Response.json({ id: "accepted" });
    if (url.startsWith("https://api.twilio.com/"))
      return new Response(null, { status: 503 });
    throw Error("Unexpected request");
  };
  const interval = globalThis.setInterval;
  globalThis.setInterval = (fn, delay, ...args) =>
    interval(fn, delay === 60000 ? 150 : delay, ...args);
  await import("./server.mjs");
} else {
  const password = randomUUID(),
    secret = randomUUID();
  const child = spawn(
    process.execPath,
    [fileURLToPath(import.meta.url), "fixture"],
    {
      env: {
        SystemRoot: process.env.SystemRoot,
        TEST_MODE: "yes",
        DATA_DIR: "data/test-" + randomUUID(),
        PUBLIC_URL: origin,
        PORT: "4398",
        ADMIN_EMAIL: "admin@example.test",
        ADMIN_PASSWORD: password,
        STRIPE_KEY: "fixture",
        STRIPE_WEBHOOK_SECRET: secret,
        TWILIO_SID: "local",TWILIO_VERIFY_SID:"local",
        TWILIO_TOKEN: "local",
        SMS_FROM: "+12535550101",
        RESEND_KEY: "local",
        EMAIL_FROM: "test@example.test",
      },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  try {
    await Promise.race([
      once(child.stdout, "data"),
      once(child, "exit").then(() => {
        throw Error("Fixture stopped");
      }),
    ]);
    function client() {
      let cookie = "";
      return async (action, fields = {}) => {
        const r = await fetch(origin + "/api", {
          method: "POST",
          headers: { cookie, "Content-Type": "application/json" },
          body: JSON.stringify({ action, ...fields }),
        });
        assert.ok(r.ok, action);
        cookie = r.headers.get("set-cookie")?.split(";")[0] || cookie;
        return r.json();
      };
    }
    const customer = client(),
      admin = client();
    await admin("login", { email: "admin@example.test", password });
    const { slots, services } = await customer("state");
    const { id } = await customer("book", {
      name: "Test",
      email: "test@example.test",
      pin: "001234",code:"321654",
      phone: "+12535550100",
      sms: true,
      authorized: true,
      device: "Phone",
      model: "Test",
      storage: "64 GB",
      slot: slots.at(-1),
      service: services[0].id,
      address: "Tacoma",
      method: "Drop-off",
    });
    await admin("status", { id, status: "Confirmed" });
    await customer("pay", { id });
    const payload = JSON.stringify({
      type: "checkout.session.completed",
      data: { object: { id: "cs_local" } },
    });
    const signature = Stripe.webhooks.generateTestHeaderString({
      payload,
      secret,
    });
    for (let i = 0; i < 2; i++) {
      const r = await fetch(origin + "/api/stripe/webhook", {
        method: "POST",
        headers: { "stripe-signature": signature },
        body: payload,
      });
      assert.equal(r.status, 200);
    }
    const payments = (await customer("state")).jobs[0].payments;
    assert.deepEqual(
      payments.map((p) => p.cents),
      [2500],
    );
    await admin("refund", { id, payment: payments[0].id });
    assert.deepEqual(
      (await customer("state")).jobs[0].payments.map((p) => p.cents),
      [2500, -2500],
    );
    for (let i = 0; i < 40; i++) {
      const state = await admin("state");
      if (
        state.receipts.length === 4 &&
        state.alerts.length === 4 &&
        state.alerts.every((n) => n.channel === "sms" && n.tries === 5)
      )
        break;
      assert.ok(i < 39, "Missing notice receipts or failure records");
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    console.log(
      "Simulated card deposit, duplicate signed event, full refund, email acceptance and SMS retries passed",
    );
  } finally {
    child.kill();
  }
}
