import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { TOTP } from "otpauth";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const otp = new TOTP(),
  password = randomUUID(),
  admin = "admin@example.test";
const url = "http://127.0.0.1:4391";
const p = spawn(process.execPath, ["server.mjs"], {
  env: {
    SystemRoot: process.env.SystemRoot,
    DATA_DIR: "data/test-" + randomUUID(),
    PORT: "4391",
    PUBLIC_URL: url,
    TEST_MODE: "yes",
    ADMIN_EMAIL: admin,
    ADMIN_PASSWORD: password,
    ADMIN_TOTP: otp.secret.base32,
  },
  stdio: ["ignore", "pipe", "inherit"],
});
function client() {
  let cookie = "";
  return async (action, data = {}, ok = true) => {
    const r = await fetch(url + "/api", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ action, ...data }),
    });
    cookie = r.headers.get("set-cookie")?.split(";")[0] || cookie;
    const x = await r.json();
    assert.equal(r.ok, ok, action + " " + x.error);
    return x;
  };
}
let browser;
try {
  await Promise.race([
    once(p.stdout, "data"),
    once(p, "exit").then(() => {
      throw Error("Server failed");
    }),
  ]);
  const c = client(),
    a = client(),
    other = client();
  await a("login", { email: admin, password, code: "bad" }, false);
  await a("login", { email: admin, password, code: otp.generate() });
  await c("register", { email: "c@example.test", password });
  await other("register", { email: "other@example.test", password });
  await a("service", { title: "Glass", description: "Screen", amount: 123 });
  const { services, slots } = await c("state");
  const config = {
    start: 10,
    end: 18,
    days: ["1", "2", "3", "4", "5", "6"],
    closures: slots[0].slice(0, 10),
    address: "Tacoma WA",
  };
  await c("settings", config, false);
  await a("settings", { ...config, instagram: "invalid" }, false);
  await a("settings", config);
  assert.ok(!(await c("state")).slots.includes(slots[0]));
  await a("settings", { ...config, closures: "" });
  const details = {
    name: "Customer",
    phone: "2535550100",
    device: "iPhone",
    model: "iPhone 15 Pro",
    storage: "256 GB",
    method: "Pickup",
    address: "Tacoma",
    service: services[0].id,
    authorized: true,
    slot: slots[0],
  };
  const { id } = await c("book", details);
  await other("book", details, false);
  assert.equal((await other("state")).jobs.length, 0);
  await other("cancel", { id }, false);
  await c("move", { id, slot: slots[1] });
  await c("status", { id, status: "Confirmed" }, false);
  const status = (status, fields = {}, ok = true) =>
    a("status", { id, status, ...fields }, ok);
  await status("Confirmed");
  await a("report", { id, condition: "Broken glass" });
  await status("Quoted", { quote: 125 });
  await status("Repairing", {}, false);
  await c("approve", { id, quote: 125 });
  await status("Repairing");
  await status("Ready", {}, false);
  await a("report", {
    id,
    condition: "Repaired",
    qc: ["Power", "Display", "Function"],
  });
  await status("Ready");
  await status("Completed", { cash: true });
  await c("message", { id, text: "Thank you" });
  await c("review", { id, text: "Good service" });
  await a("publish", { id });
  const state = await c("state");
  assert.ok(state.jobs[0].warranty);
  assert.equal(state.jobs[0].payments[0].cents, 12500);
  assert.equal(state.reviews[0], "Good service");
  const refund = { id, payment: state.jobs[0].payments[0].id, returned: true };
  await c("refund", refund, false);
  await a("refund", refund);
  await a("refund", refund, false);
  assert.equal((await c("state")).jobs[0].payments[1].cents, -12500);
  await c("cancel", await c("book", details));
  await a("item", {
    title: "Screen",
    description: "OEM",
    amount: 30,
    qty: 2,
    type: "Stock",
  });
  console.log("API lifecycle passed");
  if (process.argv.includes("--browser")) {
    browser = await chromium.launch({ channel: "msedge", headless: true });
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", (r) =>
      r.request().url().startsWith(url) ? r.continue() : r.abort(),
    );
    page.setDefaultTimeout(6000);
    await page.goto(url);
    assert.equal(await page.locator("#about").count(), 0);
    await page.setViewportSize({ width: 1366, height: 850 });
    await page.click(".desktop-nav a[href='/about']");
    await page.waitForURL(url + "/about");
    await page.reload();
    await page.waitForSelector("#about");
    assert.equal(await page.locator("#home").count(), 0);
    await page.goBack();
    await page.waitForSelector("#home");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(url + "/pricing");
    await page.locator(".catalog").first().click();
    await page.waitForSelector("#booking");
    await page.locator("#booking select").first().selectOption("Samsung");
    assert.ok(
      await page
        .locator("#booking select")
        .nth(1)
        .innerText()
        .then((x) => x.includes("Galaxy")),
    );
    await page.locator("#booking select").first().selectOption("iPhone");
    await page
      .locator("#booking select")
      .nth(1)
      .selectOption("iPhone 18 Pro Max");
    await page.locator("#booking select").nth(2).selectOption("512 GB");
    await page.locator("#booking [name=email]").fill("c@example.test");
    await page.locator("#booking [name=password]").fill(password);
    await page
      .locator("#booking form")
      .last()
      .evaluate((f) => f.requestSubmit());
    await page.getByRole("button", { name: "Request appointment →" }).waitFor();
    await page.locator("#booking [name=name]").fill("Mobile user");
    await page.locator("#booking [name=phone]").fill("2535550100");
    await page
      .locator("[name=slot]")
      .first()
      .evaluate((x) => x.click());
    await page.locator("[name=authorized]").check();
    await page
      .locator("#booking form")
      .first()
      .evaluate((f) => f.requestSubmit());
    await page.waitForSelector("text=iPhone 18 Pro Max · 512 GB");
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= 390),
    );
    await page.context().clearCookies();
    await page.goto(url + "/admin");
    await page.fill("[name=email]", admin);
    await page.fill("[name=password]", password);
    // Use a fresh OTP window for the second staff session.
    await page.waitForTimeout(otp.remaining() + 100);
    await page.fill("[name=code]", otp.generate());
    await page.click("form button");
    await page.getByText("Services", { exact: true }).click();
    await page
      .locator("[name=image]")
      .first()
      .setInputFiles({
        name: "photo.png",
        mimeType: "image/png",
        buffer: await page.screenshot(),
      });
    await page.fill("[name=title]", "Mobile test");
    await page.fill("[name=description]", "Device test");
    await page.fill("[name=amount]", "90");
    await page.locator("form button").first().click();
    await page.waitForSelector("text=Mobile test · $90");
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= 390),
    );
    assert.ok(
      (await c("state")).services[0].image.startsWith("data:image/jpeg"),
    );
    await page.getByText("Settings", { exact: true }).click();
    await page.fill("[name=address]", "Sample studio, Tacoma");
    await page.click("form[data-action=settings] button");
    await page.waitForFunction(
      () =>
        document.querySelector("[name=address]")?.defaultValue ===
        "Sample studio, Tacoma",
    );
    await page.goto(url + "/contact");
    await page.waitForSelector("text=Sample studio, Tacoma");
    assert.deepEqual(errors, []);
    console.log("Mobile browser passed");
  }
} finally {
  await browser?.close();
  p.kill();
}
