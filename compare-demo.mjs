import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const original = readFileSync(process.argv[2], "utf8");
const font = readFileSync(
  "../Frontend/node_modules/@fontsource-variable/sora/files/sora-latin-wght-normal.woff2",
).toString("base64");
const browser = await chromium.launch({ channel: "msedge", headless: true });
const routes =
  "home track book services pricing pickup portal about faq blog contact policies admin".split(
    " ",
  );
try {
  const make = async (ref) => {
    const page = await browser.newPage({
      reducedMotion: "reduce",
      colorScheme: "light",
      viewport: { width: 390, height: 844 },
    });
    page.on("pageerror", (e) => console.error(e.message));
    await page.route("**/*", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/")
        return route.fulfill({
          contentType: "text/html",
          body: ref
            ? original
            : readFileSync("../Frontend/dist/index.html", "utf8"),
        });
      if (path.startsWith("/assets/"))
        return route.fulfill({ path: "../Frontend/dist" + path });
      if (path === "/css2")
        return route.fulfill({
          contentType: "text/css",
          body:
            "@font-face{font-family:Sora;font-weight:100 800;src:url(data:font/woff2;base64," +
            font +
            ")}",
        });
      throw Error("Unexpected request " + path);
    });
    await page.goto("http://fixtrix.test/");
    await page.evaluate(() => document.fonts.ready);
    assert.ok(
      await page.evaluate(
        () => document.fonts.size > 0 && document.fonts.check("16px Sora"),
      ),
    );
    page.setDefaultTimeout(3000);
    return page;
  };
  const pair = await Promise.all([make(true), make(false)]);
  for (const width of [390, 1440, 320, 375, 430, 768, 1024, 1280, 1520, 1920]) {
    const diffs = [],
      overflow = [];
    for (const p of pair)
      await p.emulateMedia({
        colorScheme: width === 390 ? "dark" : "light",
        reducedMotion: "reduce",
      });
    for (const p of pair) await p.setViewportSize({ width, height: 900 });
    for (const p of pair) await p.mouse.move(0, 0);
    for (const key of routes) {
      const result = await Promise.all(
        pair.map(async (p) => {
          await p.evaluate((key) => {
            history.replaceState(null, "", "#" + key);
            draw(1);
            window.scrollTo(0, 0);
          }, key);
          const metrics = await p.evaluate(() => [
            document.documentElement.scrollWidth,
            document.body.scrollHeight,
          ]);
          const shot =
            width === 1440 ? await p.screenshot({ fullPage: true }) : null;
          return { metrics, shot };
        }),
      );
      if (result[1].metrics[0] > width)
        overflow.push([key, result[1].metrics[0]]);
      if (result[0].shot && !result[0].shot.equals(result[1].shot))
        diffs.push(key);
    }
    console.log(
      width,
      "overflow",
      JSON.stringify(overflow),
      "screenshot differences",
      diffs,
    );
    assert.deepEqual(overflow, []);
    // The wider layout intentionally differs from the original. Check alignment instead.
    for (const key of routes) {
      const metrics = await pair[1].evaluate((key) => {
        history.replaceState(null, "", "#" + key);
        draw();
        scrollTo(0, 0);
        const rect = (s) => document.querySelector(s).getBoundingClientRect();
        const content = rect("main>div");
        return {
          gap: content.top - rect("header").bottom,
          bottom: rect("footer").top - content.bottom,
          left: content.left,
          right: document.documentElement.clientWidth - content.right,
          logo: rect("header .logo").left,
          footer: rect("footer .grid").left,
        };
      }, key);
      const details = JSON.stringify({ width, key, metrics });
      assert.ok(metrics.gap >= 19 && metrics.bottom >= 35, details);
      for (const edge of [metrics.right, metrics.logo, metrics.footer])
        assert.ok(Math.abs(edge - metrics.left) < 1, details);
    }
    const dock = pair[1].locator(".dock");
    assert.equal(await dock.isVisible(), width <= 1024);
    if (width <= 1024) {
      await dock.getByText("Home").click();
      await pair[1].waitForSelector(".hero");
      await pair[1].evaluate(() => scrollTo(0, document.body.scrollHeight));
      assert.ok(
        await pair[1].evaluate(
          () =>
            document.querySelector("footer").getBoundingClientRect().bottom <=
            document.querySelector(".dock").getBoundingClientRect().top + 1,
        ),
      );
      await dock.getByText("Services").click();
      await pair[1].waitForSelector("#app .repair-card");
      assert.equal(await pair[1].locator(".repair-art").count(), 4);
      await pair[1].locator('.repair-card[data-device="Laptop"]').click();
      await pair[1].waitForSelector('.chip.on[data-v="Laptop"]');
      await dock.getByText("Menu").click();
      assert.equal(await pair[1].locator("#directory a .ico").count(),12);
      await pair[1].click("#directory a[href='#pricing']");
      await pair[1].waitForSelector("#app h1 .accent:text-is('pricing')");
      await dock.getByText("Repair").click();
      await pair[1].waitForSelector("#next");
      await dock.getByText("Track").click();
      await pair[1].waitForSelector("#app h1 .accent:text-is('repair')");
    }
  }
  const p = pair[1];
  await p.setViewportSize({ width: 390, height: 844 });
  const click = (s) => p.locator(s).first().click();
  const go = async (key) => {
    await p.evaluate((k) => (location.hash = k), key);
    await p.waitForFunction(
      (k) => document.querySelector("#app").innerHTML.includes(k),
      {

        book: 'id="next"',
        portal: 'id="out"',
        admin: 'id="adv"',
        track: 'id="re"',
      }[key],
    );
  };
  await go("portal");
  await click("#out");
  await click("#in");
  await go("book");
  for (const choice of [
    ["iPhone"],
    ["iPhone 16"],
    ["256 GB"],
    ["Screen"],
    [null, "10:00"],
    ["Drop-off"],
    [],
  ]) {
    for (const v of choice)
      await click(v ? '[data-v="' + v + '"]' : '[data-k="day"]');
    if(choice.includes("Drop-off"))await p.fill('[name=address]',"Sample address")
    await click("#next");
  }
  await p.waitForSelector('[aria-valuenow="100"]');
  await click(".success a");
  await p.waitForSelector("#re");
  await go("admin");
  await click("#adv");
  await go("track");
  await click("#re");
  await click('[data-v="17:00"]');
  await click("#next")
  await p.fill('[name=address]',"Sample address")
  for (let i = 0; i < 2; i++) await click("#next");
  await click(".success a");
  await click("#cx");
  await click("#cx");
  assert.ok(await p.getByText("No booking yet.", { exact: false }).count());
  console.log("Demo interactions passed");
} finally {
  await browser.close();
}
