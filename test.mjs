import sharp from "sharp";
import { DatabaseSync } from "node:sqlite";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const password = randomUUID(),
  admin = "admin@example.test";
const url = "http://127.0.0.1:4391";
const testDir = "data/test-" + randomUUID();
const launch = () => spawn(process.execPath, ["--import","./verify.fixture.mjs","server.mjs"], {
  env: {
    SystemRoot: process.env.SystemRoot,
    DATA_DIR: testDir,
    PORT: "4391",
    PUBLIC_URL: url,
    TEST_MODE: "yes",TWILIO_SID:"local",TWILIO_TOKEN:"local",TWILIO_VERIFY_SID:"local",
    TRUST_LOCAL_PROXY: "1",
    ADMIN_EMAIL: admin,
    ADMIN_PASSWORD: password,
  },
  stdio: ["ignore", "pipe", "inherit"],
});
let p = launch();
function client(ip="192.0.2.10") {
  let cookie = "";
  const call = async (action, data = {}, ok = true) => {
    const r = await fetch(url + "/api", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For":ip, cookie },
      body: JSON.stringify({ action, ...data }),
    });
    cookie = r.headers.get("set-cookie")?.split(";")[0] || cookie;
    const x = await r.json();
    assert.equal(r.ok, ok, action + " " + x.error);
    return x;
  };
  call.upload = async (payload, bytes, type="image/png", ok=true) => {
    const form = new FormData();
    form.append("payload",JSON.stringify(payload));
    form.append("file",new Blob([bytes],{type}),"test.png");
    const response = await fetch(url + "/api",{method:"POST",headers:{origin:url,cookie},body:form});
    assert.equal(response.ok,ok,"upload " + response.status);
  };
  call.read = path => fetch(url+path,{headers:{cookie}});
  return call;
}
let browser, panel;
const panelUrl = "http://127.0.0.1:4392";
try {
  await Promise.race([
    once(p.stdout, "data"),
    once(p, "exit").then(() => {
      throw Error("Server failed");
    }),
  ]);
  const health = await (await fetch(url+"/healthz")).json();
  assert.equal(health.ok,true);
  assert.equal(health.release,"development");
  const c = client(),
    a = client(),
    other = client();
  await client()("pinSend",{phone:"2535550111"});
  await a("login", { email: admin, password: password + "wrong" }, false);
  await a("login", { email: admin, password });
  await c("register", { email: "c@example.test", password });
  await other("register", { email: "other@example.test", password });
  await a("service", { title: "Glass", description: "Starting estimate \u00e2\u20ac\u00a2 parts and labor", amount: 123 });
  const { services, slots } = await c("state");
  assert.ok(services.every(s => s.description === "Estimate includes parts and labor"));
  assert.equal(services.find(s => s.title === "Glass").amount,123);
  const config = {
    start: 10,
    end: 18,
    days: ["1", "2", "3", "4", "5", "6"],
    closures: slots[0].slice(0, 10),
    address: "Tacoma WA",
    email: "shop@example.test", phone: "2535550100",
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
    method: "Pickup",
    address: "Tacoma",
    service: services[0].id,
    authorized: true,
    slot: slots[0],
  };
  await c("book", { ...details, expectedAmount: 9999 }, false);
  await c("book", { ...details, address: "" }, false);
  const firstGuest=client();
  const guestBooking=await firstGuest("book",{...details,slot:slots.at(-1)});
  const draft = new URL(guestBooking.emailUrl);
  assert.equal(draft.protocol,"mailto:");
  assert.equal(draft.pathname,"fixtrix42@gmail.com");
  assert.ok(draft.searchParams.get("subject").includes(guestBooking.id));
  for(const value of [details.name, details.phone, details.address, details.model, slots.at(-1)])
    assert.ok(draft.searchParams.get("body").includes(value));
  assert.equal((await firstGuest("state")).jobs[0].id,guestBooking.id);
  assert.equal((await client()("state")).jobs,undefined);
  const { id } = await c("book", details);
  await other("book", details, false);
  assert.equal((await other("state")).jobs.length, 0);
  await other("cancel", { id }, false);
  await c("move", { id, slot: slots[1] });
  await c("status", { id, status: "Confirmed" }, false);
  const status = (status, fields = {}, ok = true) =>
    a("status", { id, status, ...fields }, ok);
  const dispatch = { id, rider: "Taylor", riderPhone: "2535550110", minutes: 25 };
  await a("dispatch", dispatch, false);
  await status("Confirmed");
  await c("dispatch", dispatch, false);
  await status("Quoted", { quote: 125 }, false);
  const rider = client();
  async function sendRider(stage) {
    await a("dispatch", dispatch);
    const trip = (await a("follow")).find((x) => x.id === id).trip;
    await rider("riderLogin", {password:"wrong"}, false);
    const access = await rider("riderLogin", {password:trip.password});
    const pending = await rider("riderInfo", access);
    assert.equal(pending.address, undefined);
    assert.equal(pending.phone, undefined);
    assert.equal((await c("follow"))[0].trip.password, undefined);
    await a("arrive", {id}, false);
    await rider("riderAccept", access);
    assert.equal((await rider("riderInfo", access)).phone, details.phone);
    assert.equal((await c("follow"))[0].trip.phone, dispatch.riderPhone);
    assert.equal((await rider("riderInfo", access)).status, stage);
    await rider("riderInfo", { id, token: "invalid" }, false);
    const loc = {
      ...access,
      timestamp: Date.now(),
      lat: 47.25,
      lng: -122.44,
      accuracy: 6,
    };
    await rider("riderLocation", loc, false);
    await rider("riderLocation",{...loc,consent:true,timestamp:Date.now()-61000},false);
    await rider("riderLocation",{...loc,consent:true,lat:95},false);
    await rider("riderLocation", { ...loc, consent: true });
    const tracking = (await c("follow")).find((x) => x.id === id).trip;
    assert.equal(tracking.link, undefined);
    assert.equal(tracking.position.lat, 47.25);
    assert.equal((await other("follow")).length, 0);
    await rider("riderStop", access);
    assert.equal((await c("follow"))[0].trip.position, null);
    await a("eta", { id, minutes: 12 });
    await c("arrive", { id }, false);
    await a("arrive", { id });
    await rider("riderInfo", access, false);
    await rider("riderLogin", {password:trip.password}, false);
    assert.equal((await c("follow"))[0].trip, null);
  }
  await sendRider("Out for pickup");
  await a("receive", { id });
  for (const daysToRepair of [0, 16, 1.5])
    await a("duration", { id, daysToRepair }, false);
  await a("duration", { id, daysToRepair: 4 });
  await a("report", { id, condition: "Broken glass", photo: "data:image/png;base64,AAAA" }, false);
  const png = await sharp({create:{width:16,height:16,channels:3,background:"red"}}).png().toBuffer();
  const report = {action:"report",id,condition:"Broken glass"};
  await other.upload(report,png,"image/png",false);
  await a.upload(report,png,"image/jpeg",false);
  await a.upload(report,png.subarray(0,14),"image/png",false);
  await a.upload(report,Buffer.alloc(5*1024*1024+1),"image/png",false);
  await a.upload(report,png);
  const photo = (await a("inspectionPhoto",{id})).photo;
  assert.match(photo,/^\/media\/inspection\//);
  assert.equal((await other.read(photo)).status,404);
  assert.equal((await client().read(photo)).status,404);
  const bytes = Buffer.from(await (await c.read(photo)).arrayBuffer());
  assert.equal((await sharp(bytes).metadata()).format,"webp");
  assert.equal((await a.read(photo)).status,200);
  const dashboard = await a("state");
  assert.equal(dashboard.pending, 0);
  assert.equal(dashboard.jobs[0].photo, undefined);
  assert.equal(dashboard.jobs[0].hasPhoto, true);
  assert.equal((await a("inspectionPhoto", {id})).photo, photo);
  await other("inspectionPhoto", {id}, false);
  assert.equal((await c("state")).jobs[0].photo, photo);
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
  await status("Completed", { cash: true }, false);
  assert.equal((await c("state")).jobs[0].invoice, undefined);
  await other("requestDelivery",{id},false);
  await a("rejectDelivery",{id});
  await c("requestDelivery",{id});
  await sendRider("Out for delivery");
  await status("Completed", { cash: true, warrantyPart: "Camera" }, false);
  await status("Completed", { cash: true, warrantyPart: "Display" });
  await c("message", { id, text: "Thank you" });
  await c("review", { id, text: "Good service" });
  await a("publish", { id });
  const state = await c("state");
  const today = new Date().toLocaleDateString("en-CA", {timeZone:"America/Los_Angeles"});
  const term = (Date.parse(state.jobs[0].warranty) - Date.parse(today)) / 86400000;
  assert.ok(term >= 181 && term <= 184);
  assert.equal(state.jobs[0].invoice.warrantyPart, "Display");
  assert.equal(state.jobs[0].invoice.warranty, state.jobs[0].warranty);
  assert.ok(state.jobs[0].deliveredAt);
  const invoice = state.jobs[0].invoice;
  assert.equal(invoice.number, "INV-" + id);
  assert.equal(invoice.totalCents, 12500);
  assert.equal(invoice.paidCents, 12500);
  assert.equal(invoice.issuedAt, state.jobs[0].deliveredAt);
  await status("Completed", { cash: true }, false);
  assert.equal(state.jobs[0].payments[0].cents, 12500);
  assert.equal(state.reviews[0], "Good service");
  const refund = { id, payment: state.jobs[0].payments[0].id, returned: true };
  await c("refund", refund, false);
  await a("refund", refund);
  await a("refund", refund, false);
  assert.equal((await c("state")).jobs[0].payments[1].cents, -12500);
  assert.deepEqual((await c("state")).jobs[0].invoice, invoice);
  await c("cancel", await c("book", details));
  await a("item", {
    title: "Screen",
    description: "OEM",
    amount: 30,
    qty: 2,
    type: "Stock",
  });
  let suffix=0;
  for (const optional of [{}, {description:null}, {description:""}, {description:"   "}]) {
    const guest = client();
    const result = await guest("book", {...details, ...optional,phone:"253555014"+suffix++,email:"c@example.test",service:"other-repair",slot:(await guest("state")).slots[0]});
    const job = (await guest("state")).jobs[0];
    assert.equal(job.id,result.id);
    assert.equal(job.description,"");
    assert.ok(!(await c("state")).jobs.some(row=>row.id===result.id));
    await c("cancel", {id:result.id}, false);
    await a("internalNote",{id:result.id,text:"staff only"});
    assert.equal((await guest("state")).jobs[0].internalNotes,undefined);
    await guest("internalNote",{id:result.id,text:"no"},false);
    assert.equal((await guest("state")).jobs[0].id,result.id);
    await guest("cancel",{id:result.id});
  }
  const item = (await a("state")).items[0];
  assert.equal(item.qty, 2);
  await a("item", {...item, qty: 3});
  assert.equal((await a("state")).items[0].qty, 3);
  await a("item", {id:item.id, delete:true});
  assert.equal((await a("state")).items.length, 0);
  const person = {email:"other@example.test", password};
  await a("customer", {email:person.email});
  assert.ok(!(await other("state")).email);
  await other("login", person, false);
  await a("customer", {email:person.email});
  await other("login", person);
  const drop = await other("book", {...details, method:"Drop-off"});
  await a("status", {id:drop.id, status:"Confirmed"});
  await a("receive", {id:drop.id});
  assert.equal((await other("state")).jobs[0].status,"Received");
  const dropId = {id:drop.id};
  await a("duration", {...dropId,daysToRepair:1});
  await a("report", {...dropId,condition:"Intake"});
  await a("status", {...dropId,status:"Quoted",quote:80});
  await other("approve", {...dropId,quote:80});
  await a("status", {...dropId,status:"Repairing"});
  await a("report", {...dropId,condition:"Repaired",qc:["Power","Display","Function"]});
  await a("status", {...dropId,status:"Ready"});
  await a("status", {...dropId,status:"Completed",cash:true,warrantyPart:"None"});
  assert.equal((await other("state")).jobs[0].invoice.paidCents,8000);
  assert.equal((await other("state")).jobs[0].invoice.warranty,undefined);
  await a("service", {title:"Test service",description:"Test",amount:40});
  const added = (await c("state")).services.find(s => s.title==="Test service");
  await a("service", {...added,amount:50});
  assert.equal((await c("state")).services.find(s => s.id===added.id).amount,50);
  await a("service", {id:added.id,delete:true});
  assert.ok(!(await c("state")).services.some(s => s.id===added.id));
  await other("logout");
  assert.ok(!(await other("state")).email);
  for (const [origin,body] of [["https://example.invalid",'{"action":"state"}'],[url,"{"]]) {
    const r = await fetch(url+"/api",{method:"POST", headers:{origin,"content-type":"application/json"},body});
    assert.equal(r.status,400);
  }
  await a("logout");
  assert.ok(!(await a("state")).staff);
  await a("login", {email:admin,password});
  const rateClient = client();
  for (let i=0; i<12; i++) {
    const rejected = await rateClient("book", {email:"limit@example.test"}, false);
    if (i===11) assert.match(rejected.error,/Too many requests/);
  }
  const db = new DatabaseSync(testDir + "/shop.db", {readOnly:true});
  const persisted = db.prepare("SELECT value FROM records WHERE id=?").get(id);
  assert.equal(JSON.parse(persisted.value).invoice.number, invoice.number);
  assert.equal(JSON.parse(persisted.value).photo,photo);
  db.close();
  console.log("API lifecycle and independent SQLite read passed");
  if (process.argv.includes("--browser")) {
    panel = spawn(process.execPath, ["server.mjs"], {
      cwd:process.env.TEST_ADMIN_DIR || "../Admin", env:{SystemRoot:process.env.SystemRoot,ADMIN_PORT:"4392",BACKEND_URL:url},
      stdio:["ignore","pipe","inherit"]
    });
    await once(panel.stdout,"data");
    browser = await chromium.launch({ channel: process.env.TEST_BROWSER || "msedge", headless: true });
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", (r) =>
      (r.request().url().startsWith(url) || r.request().url().startsWith(panelUrl)) ? r.continue() : r.abort(),
    );
    page.setDefaultTimeout(6000);
    const domain = "https://fixtrix.net";
    const bot = await browser.newPage({javaScriptEnabled:false, userAgent:"Googlebot",viewport:{width:390,height:844}});
    const xml = await (await bot.request.get(url+"/sitemap.xml")).text();
    const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]);
    assert.equal(new Set(urls).size,18);
    assert.match(await (await bot.request.get(url+"/robots.txt")).text(),/Allow: \/\s+Sitemap: https:\/\/fixtrix.net\/sitemap.xml/);
    const titles=new Set(), descriptions=new Set(), links=new Set();
    const started=Date.now();
    for(const address of urls){
      assert.ok(address.startsWith(domain+"/"));
      const response=await bot.goto(url+address.slice(domain.length));
      assert.equal(response.status(),200,address);
      assert.ok(!response.headers()["x-robots-tag"]);
      const meta=await bot.evaluate(()=>{
        const read=q=>document.querySelector(q)?.content;
        return {title:document.title,desc:read('meta[name=description]'),robots:read('meta[name=robots]'),
          canonical:document.querySelector('link[rel=canonical]').href,
          graph:JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent)["@graph"],
          h1:document.querySelectorAll("h1").length, fits:document.documentElement.scrollWidth<=innerWidth,
          image:read('meta[property="og:image"]'),twitter:read('meta[name="twitter:image"]'),
          links:Array.from(document.querySelectorAll('a[href],link[rel=icon],img[src]'),e=>e.href||e.src)};
      });
      assert.equal(meta.h1,1,address);
      assert.ok(meta.fits,address);
      assert.equal(meta.canonical,address);
      assert.match(meta.robots,/^index,/);
      assert.match(meta.title,/FIXTRIX/);
      assert.ok(meta.desc);
      titles.add(meta.title); descriptions.add(meta.desc);
      assert.equal(meta.image,meta.twitter);
      assert.ok(meta.image.startsWith(domain+"/"));
      links.add(meta.image.slice(domain.length));
      for(const type of ["Organization","WebSite",...(address===domain+"/"?[]:["BreadcrumbList"]),...(address.endsWith("/services")?["Service"]:[])])
        assert.ok(meta.graph.some(g=>g["@type"]===type),address);
      for(const link of meta.links)if(link.startsWith(url+"/"))links.add(new URL(link).pathname);
    }
    assert.equal(titles.size,18);assert.equal(descriptions.size,18);
    links.add("/brand/logo.png");
    for(const link of links)assert.equal((await bot.request.get(url+link)).status(),200,link);
    for(const link of ["/admin","/customer.html","/api"])assert.match((await bot.request.get(url+link)).headers()["x-robots-tag"],/noindex/);
    console.log("SEO crawl, 18 pages and",links.size,"internal targets in",Date.now()-started,"ms");
    await bot.close();
    await page.goto(url);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator(".hero h1").waitFor();
    assert.equal(await page.locator(".bench").count(),0);
    const cityLinks = await page.locator(".city-list a").evaluateAll(nodes=>nodes.map(n=>n.href));
    assert.equal(new Set(cityLinks).size,12);
    assert.equal(await page.locator(".city-list a svg").count(),12);
    assert.deepEqual(await page.locator(".city-map a").evaluateAll(nodes=>nodes.map(n=>n.href)),cityLinks);
    await page.getByText("Good service",{exact:true}).waitFor();
    assert.equal(await page.getByText("Testimonials (sample)").count(),0);
    for (const width of [1440,820,390]) {
      await page.setViewportSize({width,height:900});
      await page.goto(url);
      await page.locator(".hero .fan").waitFor();
      assert.equal(await page.locator(".hero .handset:visible").count(),3);
      assert.equal(await page.locator(".repair-card").count(),0);
      const showcase = page.locator(".device-showcase");
      assert.equal(await showcase.locator('.device-lineup a[href="/booking"]').count(),6);
      assert.equal(await showcase.locator('a[href="/pickup"]').count(),1);
      assert.ok(await showcase.locator("img").evaluate(async img=>{
        await img.decode();
        return img.naturalWidth >= 1920 && img.clientWidth > 0;
      }));
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.equal(await page.locator('a[href*="admin" i]').count(),0);
      if (width < 1025) {
        await page.click("#menu");
        await page.click('#directory a[href="/services"]');
      } else await page.click('#nav a[href="/services"]');
      await page.waitForSelector(".repair-card");
      assert.equal(await page.locator(".repair-card").count(),4);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    for (const route of ["about","pricing","pickup","faq","blog","privacy","terms","refund","warranty","policies"]) {
      await page.goto(url + "/" + route);
      await page.locator("h1").first().waitFor();
      if (["terms","policies","warranty"].includes(route)) {
        const copy = await page.locator("main").innerText();
        assert.match(copy,/6-month/i);
        assert.match(copy,/physical damage/i);
        assert.doesNotMatch(copy,/one.year|12.month/i);
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), route);
    }
    await page.goto(url + "/services");
    assert.equal(await page.locator(".repair-card").count(), 4);
    await page.goto(url + "/contact");
    await page.locator('a[href="mailto:shop@example.test"]').waitFor();
    await page.locator('a[href="tel:2535550100"]').waitFor();
    await page.goto(url + "/policies");
    await page.locator("h1").waitFor();
    await page.goto(url + "/admin");
    await page.waitForSelector("[name=password]");
    const guestPage = await browser.newPage({viewport:{width:390,height:844}});
    guestPage.setDefaultTimeout(7000);
    await guestPage.goto(url + "/booking");
    for (const v of ["iPhone","iPhone 18 Pro Max","other-repair"]) {
      await guestPage.click('[data-v="'+v+'"]');
      if(v==="other-repair") assert.equal(await guestPage.locator("[name=otherIssue]").evaluate(el=>el.required),false);
      await guestPage.click("#next");
    }
    await guestPage.click("[data-k=day]");
    await guestPage.click("[data-k=time]");
    await guestPage.click("#next");
    for (const v of ["Drop-off"]) await guestPage.click('[data-v="'+v+'"]');
    for(const [key,val] of Object.entries({name:"Guest blank",email:"guest@example.test",address:"Tacoma WA",phone:"2535550101"}))
      await guestPage.fill("[name="+key+"]",val);
    assert.equal(await guestPage.locator("[name=password]").count(),0);
    await guestPage.click("#next");
    await guestPage.click("#send-code");
    await guestPage.getByText(/SMS requested/).waitFor();
    await guestPage.fill("[name=code]","321654");
    await guestPage.fill("[name=pin]","098765");
    await guestPage.check("[name=authorized]");
    await guestPage.click("#next");
    const email = new URL(await guestPage.locator('.success a[href^="mailto:"]').getAttribute("href"));
    assert.ok(email.searchParams.get("body").includes("guest@example.test"));
    assert.doesNotMatch(email.href,/098765|321654/);
    await guestPage.click('.success a[href="/customer.html"]');
    await guestPage.waitForSelector("#tracking article");
    assert.equal(await guestPage.locator('a[href*="admin" i]').count(),0);
    await guestPage.close();
    await page.goto(url + "/booking");
    await page.waitForSelector("#repair-form");
    const choice = async (v) => page.click('[data-v="' + v + '"]');
    const next = async () => page.click("#next");
    await choice("Samsung");
    await next();
    await page.waitForSelector('[data-v="Galaxy S26 Ultra"]');
    await page.click("#back");
    await choice("iPhone");
    await next();
    await choice("iPhone 18 Pro Max");
    await next();
    await page.getByText("What needs fixing?",{exact:true}).waitFor();
    assert.equal(await page.locator(".markers button").count(),6);
    assert.equal(await page.locator('[data-k="storage"]').count(),0);
    await choice("other-repair");
    await page.fill("[name=otherIssue]", "Phone keeps restarting");
    await next();
    await page.click("#back");
    assert.equal(await page.inputValue("[name=otherIssue]"), "Phone keeps restarting");
    await next();
    await page.click("[data-k=day]");
    await page.click("[data-k=time]");
    await next();
    await choice("Pickup");
    await page.fill("[name=address]", "Sample address, Tacoma, WA");
    await page.context().grantPermissions(["geolocation"], {origin:url});
    await page.context().setGeolocation({latitude:47.251, longitude:-122.44, accuracy:6});
    await page.click("#pin");
    await page.getByText(/Pin set/).waitFor();
    await page.fill("[name=name]", "Mobile user");
    await page.fill("[name=phone]", "2535550100");
    await page.fill("[name=email]", "c@example.test");
    await next();
    await page.fill("[name=code]","321654");
    await page.fill("[name=pin]","012345");
    await page.waitForSelector('[aria-valuenow="83"]');
    await page.check("[name=authorized]");
    await next();
    await page.waitForSelector('[aria-valuenow="100"]');
    assert.match(await page.locator('.success a[href^="mailto:"]').getAttribute("href"),/47.251%2C-122.44/);
    await page.click('.success a[href="/customer.html"]');
    await page.waitForSelector("#tracking article");
    await page.getByRole("button",{name:"Sign out"}).click();
    await page.fill("[name=pin]","012345");
    await page.getByRole("button",{name:"Track repairs",exact:true}).click();
    await page.waitForSelector("#tracking article");
    const mobile = (await a("state")).jobs.find(
      (j) => j.name === "Mobile user",
    );
    assert.equal(mobile.description,"Phone keeps restarting");
    assert.equal(mobile.estimate,null);
    assert.equal(mobile.storage, undefined);
    assert.equal(mobile.model, "iPhone 18 Pro Max");
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= 390),
    );
    const customer = await browser.newPage({storageState: await page.context().storageState(), viewport:{width:390,height:844}});
    await customer.goto(url + "/customer.html");
    await page.goto(panelUrl);
    await page.fill("[name=email]", admin);
    await page.fill("[name=password]", password);
    assert.equal(await page.locator("[name=code]").count(), 0);
    await page.click("form button");
    await page.waitForSelector("#search");
    await page.getByRole("button",{name:"SEO",exact:true}).click();
    await page.selectOption("#seo-page","faq");
    await page.fill("[name=slug]","/answers");
    await page.fill("[name=title]","FIXTRIX answers");
    await page.uncheck("[name=index]");
    await page.click("button:has-text('Save SEO')");
    await page.waitForFunction(()=>document.querySelector("[name=canonical]")?.placeholder.endsWith("/answers"));
    const oldFaq = await page.request.get(url+"/faq",{maxRedirects:0});
    assert.equal(oldFaq.status(),301);
    assert.equal(oldFaq.headers().location,"/answers");
    const answer = await page.request.get(url+"/answers");
    assert.match(await answer.text(),/<title>FIXTRIX answers<\/title>/);
    assert.match(answer.headers()["x-robots-tag"],/noindex/);
    assert.doesNotMatch(await (await page.request.get(url+"/sitemap.xml")).text(),/answers|faq/);
    await page.getByRole("button",{name:"Bookings",exact:true}).click();
    await page.fill("#search","Guest blank");
    await page.getByText(/No description provided/).first().waitFor();
    await page.fill("#search", "Mobile user");
    await page.getByText(/Phone keeps restarting/).first().waitFor();
    await page.selectOption("#filter", "Requested");
    assert.equal(await page.locator("article:visible").count(), 1);
    assert.ok(
      (await page.locator("article:visible").innerText()).includes("iPhone 18 Pro Max"),
    );
    await page.click('article:visible [data-extra="Confirmed"]');
    await page.waitForSelector("article[data-status=Confirmed]");
    assert.equal(
      (await a("state")).jobs.find((j) => j.id === mobile.id).status,
      "Confirmed",
    );
    const dispatch = page.locator('article[data-status="Confirmed"] form[data-action="dispatch"]');
    if (!(await dispatch.isVisible())) await dispatch.locator("../summary").click();
    await dispatch.locator("[name=rider]").fill("Demo rider");
    await dispatch.locator("[name=riderPhone]").fill("2535550110");
    await dispatch.locator("button").click();
    const href = await page.locator('a[href="/rider"]').getAttribute("href");
    const rider = await browser.newPage({permissions:["geolocation"],geolocation:{latitude:47.26,longitude:-122.45,accuracy:7},viewport:{width:390,height:844}});
    await rider.goto(new URL(href,panelUrl).href);
    await rider.fill("#password", await page.locator(".trip code").first().textContent());
    await rider.click("#signin button");
    await rider.click("#accept");
    await rider.waitForSelector("#call");
    await rider.click("#start");
    await rider.locator("#state").filter({hasText:"Sharing"}).waitFor({timeout:8000});
    await customer.waitForSelector('.live-trip a[href="tel:2535550110"]',{timeout:14000});
    await customer.waitForSelector(".live-trip svg",{timeout:14000});
    page.once("dialog", d=>d.accept());
    await page.getByText("Arrived for pickup",{exact:true}).first().click();
    await rider.getByText("Assignment unavailable").waitFor({timeout:12000});
    const intake = page.locator('form[data-action="report"][data-id="'+mobile.id+'"]');
    await intake.locator("../summary").click();
    await intake.locator("[name=condition]").fill("Glass inspected");
    await intake.locator("[name=photo]").setInputFiles({name:"glass.png",mimeType:"image/png",buffer:png});
    await intake.getByText("Save report").click();
    await intake.locator('[data-action="inspectionPhoto"]').waitFor({state:"attached"});
    if (!(await intake.isVisible())) await intake.locator("../summary").click();
    await intake.getByText("View photo").click();
    await page.waitForFunction(()=>[...document.images].some(img=>img.src.includes("/media/inspection/") && img.naturalWidth>0));
    await page.getByRole("button", { name: "Services", exact: true }).click();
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
      (await c("state")).services[0].image.startsWith("/media/general/"),
    );
    await page.waitForFunction(()=>[...document.images].some(img=>img.src.includes("/media/general/") && img.naturalWidth>0));
    for (const width of [1440,820,390]) {
      await page.setViewportSize({width,height:900});
      await page.getByText("Customers",{exact:true}).first().click();
      await page.getByText(/c@example.test/).first().waitFor();
      await page.getByText("Guest blank",{exact:true}).first().waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await page.fill("#find-customer","2535550101");
    assert.equal(await page.locator("article:visible").count(),1);
    await page.fill("#find-customer","Mobile user");
    assert.match(await page.locator("article:visible").innerText(),/PIN set/);
    await page.fill("#find-customer","");
    const history = page.locator("article").filter({hasText:"c@example.test"}).first();
    await history.locator("summary").click();
    await history.locator('[data-action="history"]').first().click();
    assert.equal(await page.locator("article:visible").count(),1);
    assert.match(await page.inputValue("#search"),/^FX-/);
    await page.getByRole("button",{name:"Inventory",exact:true}).click();
    await page.waitForSelector('form[data-action="item"]');
    await page.getByText("Reports", { exact: true }).first().click();
    await page.getByText(/All-time totals/).waitFor();
    await page.getByText("Settings", { exact: true }).click();
    await page.fill("[name=address]", "Sample studio, Tacoma");
    await page.click("form[data-action=settings] button");
    await page.waitForFunction(
      () =>
        document.querySelector("[name=address]")?.defaultValue ===
        "Sample studio, Tacoma",
    );
    await page.getByRole("button",{name:"Sign out",exact:true}).click();
    await page.waitForSelector("[name=password]");
    await page.goto(url + "/contact");
    await page.waitForSelector("text=Sample studio, Tacoma");
    assert.deepEqual(errors, []);
    console.log("Mobile browser passed");
  }
  const restartClient=client("192.0.2.20");
  const scheduled=await returningTrip();
  async function returningTrip(){
    const owner=client("192.0.2.21");
    await owner("login",{email:"c@example.test",password});
    const id=(await owner("book",{...details,phone:"2535550143",slot:(await owner("state")).slots.at(-1)})).id;
    await a("status",{id,status:"Confirmed"});
    await a("dispatch",{...dispatch,id});
    const row=(await a("state")).jobs.find(j=>j.id===id);
    assert.ok(!row.assignment);
    const access=await client()("riderLogin",{password:row.trip.password});
    await client()("riderAccept",access);
    return access;
  }
  await restartClient("pinLogin",{phone:"2535550142",pin:"888888"},false);
  const stopped = once(p,"exit");
  p.kill();
  await stopped;
  p = launch();
  await once(p.stdout,"data");
  await c("login",{email:"c@example.test",password});
  assert.ok((await client()("riderInfo",scheduled)).accepted);
  await restartClient("pinLogin",{phone:"2535550142",pin:"012345"},false);
  const returning=client();
  await returning("login",{email:"c@example.test",password});
  assert.ok((await returning("state")).jobs.some(job=>job.id===scheduled.id));
  assert.deepEqual(Buffer.from(await (await c.read(photo)).arrayBuffer()),bytes);
  assert.equal((await client().read(photo)).status,404);
  console.log("Private image upload, access and restart persistence passed");
} finally {
  await browser?.close();
  panel?.kill();
  p.kill();
}
