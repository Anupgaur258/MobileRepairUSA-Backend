import { mobileAccounts } from "./mobile.mjs";
import { createSEO } from "./seo.mjs";
import { mediaStore } from "./media.mjs";
﻿import http from "node:http";
import { isIP } from "node:net";
import { DatabaseSync, backup } from "node:sqlite";
import {
  createHash,
  randomUUID,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { readFileSync, mkdirSync, existsSync, statfsSync, statSync } from "node:fs";
import { extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL(".", import.meta.url)));
if (!process.env.TEST_MODE && existsSync(".env")) process.loadEnvFile(".env");
const env = process.env,
  port = Number(env.PORT || 4100),
  origin = env.PUBLIC_URL || "http://localhost:" + port;
const releaseId = "development"; // Set by the verified production packaging step.
const Stripe = (env.STRIPE_KEY||env.STRIPE_WEBHOOK_SECRET) ? (await import("stripe")).default : null;
const admin = env.ADMIN_EMAIL?.toLowerCase(),
  stripe = env.STRIPE_KEY && new Stripe(env.STRIPE_KEY);
const data = env.DATA_DIR || "data";
mkdirSync(data, { recursive: true });
const uri = env.MONGODB_URI;
const channels = {
  email: !!(env.RESEND_KEY && env.EMAIL_FROM),
  sms: !!(env.TWILIO_SID && env.TWILIO_TOKEN && env.SMS_FROM),
  whatsapp: !!(env.TWILIO_SID && env.TWILIO_TOKEN && env.WHATSAPP_FROM),
};
// SQLite has a single writer. Keep only polling and scheduling fields in memory.
const summaries = new Map();
function indexJob(j) {
  const { id, email, customerId, guestId, status, slot, checkout, reminded, published, review } = j;
  summaries.set(id, { id, email, customerId, guestId, status, slot, checkout, reminded, published, review, events: j.history.length });
}
function jobList() {
  return db ? Array.from(summaries.values()).reverse() : all("job");
}
const db = uri ? null : new DatabaseSync(data + "/shop.db");
let records;
if (uri) {
  const { MongoClient, ObjectId } = await import("mongodb");
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  const collection = client.db().collection("records");
  await collection.createIndex({ kind: 1, sequence: -1 });
  records = {
    async all(kind) {
      const rows = await collection
        .find({ kind })
        .sort({ sequence: -1 })
        .toArray();
      return rows.map((row) => row.value);
    },
    async get(id) {
      if (typeof id !== "string") return null;
      return (await collection.findOne({ _id: id }))?.value ?? null;
    },
    async save(kind, value) {
      await collection.updateOne(
        { _id: value.id, kind },
        { $set: { value }, $setOnInsert: { sequence: new ObjectId() } },
        { upsert: true },
      );
      return value;
    },
    remove: (id) => collection.deleteOne({ _id: id }),
  };
} else {
  db.exec(
    "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS records(kind TEXT,id TEXT PRIMARY KEY,value TEXT)",
  );
  for (const row of db.prepare("select value from records where kind='job' order by rowid").iterate()) indexJob(JSON.parse(row.value));
  const all = (k) =>
    db
      .prepare("select value from records where kind=? order by rowid desc")
      .all(k)
      .map((x) => JSON.parse(x.value));
  const get = (id) =>
    JSON.parse(
      db.prepare("select value from records where id=?").get(id)?.value ||
        "null",
    );
  function save(k, x) {
    db.prepare(
      "insert into records values(?,?,?) on conflict(id) do update set value=excluded.value where kind=excluded.kind",
    ).run(k, x.id, JSON.stringify(x));
    if (k === "job") indexJob(x);
    return x;
  }
  const remove = (id) => db.prepare("delete from records where id=?").run(id);
  records = { all, get, save, remove };
}
const { all, get, save, remove } = records;
if (!(await get("seed"))) {
  for (const [title, amount] of [
    ["Diagnostic", 39],
    ["Liquid damage inspection", 69],
    ["Camera repair", 99],
    ["Charging port", 89],
    ["Battery replacement", 79],
    ["Screen replacement", 149],
  ])
    await save("service", {
      id: randomUUID(),
      title,
      amount,
      description: "Starting estimate â€¢ parts and labor",
    });
  await save("meta", { id: "seed" });
}
const check = (ok, message = "Invalid request") => {
  if (!ok) throw { message, public: true };
};
const field = (v, max = 180) => {
  check(
    typeof v === "string" && v.trim() && v.length <= max,
    "Check required fields and length",
  );
  return v.trim();
};
const amount = (v) => {
  check(
    Number(v) > 0 && Number(v) <= 100000 && /^\d+(\.\d{1,2})?$/.test(String(v)),
    "Enter a valid amount",
  );
  return Number(v);
};
const media = mediaStore(env.UPLOAD_DIR || (
  env.NODE_ENV === "production" || origin === "https://fixtrix.net"
    ? "/var/www/mbbrep/uploads" : resolve(data, "uploads")
), check);
const stamp = () => new Date().toISOString();
const day = (i) => {
  const local = new Date().toLocaleDateString("en-CA", {
    timeZone: "America/Los_Angeles",
  });
  return new Date(Date.parse(local) + i * 86400000).toISOString().slice(0, 10);
};
// Persist assignment and token digest only. Rotate the login password on restart.
const trips = new Map();
const moving = ["Out for pickup", "Out for delivery"];
const tripDigest=token=>createHash("sha256").update(token).digest("hex");
for(const row of await jobList()){
  if(!moving.includes(row.status))continue;
  const {assignment}=await get(row.id);
  if(assignment?.expiry>Date.now())trips.set(row.id,{...assignment,password:randomBytes(12).toString("hex")});
}
function point(p) {
  check(
    p &&
      Number.isFinite(p.lat) &&
      Math.abs(p.lat) <= 90 &&
      Number.isFinite(p.lng) &&
      Math.abs(p.lng) <= 180,
    "Invalid coordinates",
  );
  return { lat: p.lat, lng: p.lng };
}
function activeTrip(id) {
  const t = trips.get(id);
  if (!t) return;
  if (t.expiry <= Date.now()) {
    trips.delete(id);
    return;
  }
  if (t.position && Date.now() - t.position.timestamp > 60000) delete t.position;
  return t;
}
setInterval(() => {
  for (const id of trips.keys()) activeTrip(id);
}, 15000);
function tracking(j, staff) {
  const t = activeTrip(j.id);
  if (!t) return null;
  return {
    position: t.position || null,
    accepted: !!t.accepted,
    ...(t.accepted ? { phone: t.phone } : {}),
    ...(staff ? { link: "/rider", password: t.password } : {}),
  };
}
async function riderApi(b) {
  const t = activeTrip(b.id);
  check(
    t && typeof b.token==="string" && t.digest===tripDigest(b.token),
    "Trip closed or link expired. Stop sharing and contact FIXTRIX.",
  );
  if (b.action === "riderAccept") {
    check(!t.accepted, "Already accepted");
    const job=await get(b.id);
    check(job&&moving.includes(job.status)&&activeTrip(b.id)===t);
    job.assignment.accepted=t.accepted=true;
    await update(job,"Rider accepted assignment");
    return {};
  }
  if (b.action === "riderInfo") {
    const j = await get(b.id);
    check(j && moving.includes(j.status));
    return {
      id: j.id,
      rider: j.rider,
      accepted: !!t.accepted,
      ...(t.accepted ? { address: j.address, customer: j.name, phone: j.phone } : {}),
      eta: j.eta,
      status: j.status,
    };
  }
  check(t.accepted, "Accept your assignment first");
  if (b.action === "riderStop") {
    delete t.position;
    return {};
  }
  check(b.action === "riderLocation" && b.consent === true);
  const at = Date.now();
  check(
    Number.isFinite(b.timestamp) && Math.abs(at - b.timestamp) < 60000,
    "GPS fix is stale. Check your device time.",
  );
  check(Number.isFinite(b.accuracy) && b.accuracy >= 0);
  if (!t.position || t.position.timestamp < b.timestamp)
    t.position = {
      ...point(b),
      accuracy: Math.round(b.accuracy),
      at,
      timestamp: b.timestamp,
    };
  return {};
}
const closed = ["Cancelled", "Rejected", "Completed"];
async function settings() {
  return (
    (await get("studio")) || {
      phone: "",
      email: "",
      address: "",
      instagram: "",
      start: 10,
      end: 18,
      days: [1, 2, 3, 4, 5, 6],
      closures: [],
    }
  );
}
async function slots() {
  const config = await settings();
  const busy = new Set(
    (await jobList())
      .filter((j) => !closed.includes(j.status))
      .map((j) => j.slot),
  );
  return Array.from({ length: 30 }, (_, i) => day(i + 1))
    .filter(
      (d) =>
        config.days.includes(new Date(d).getUTCDay()) &&
        !config.closures.includes(d),
    )
    .flatMap((d) =>
      Array.from(
        { length: config.end - config.start },
        (_, i) => d + " " + String(config.start + i).padStart(2, "0") + ":00",
      ),
    )
    .filter((s) => !busy.has(s));
}
const sessions = new Map(),
  attempts = new Map();
const mobile=mobileAccounts({env,get,save,check,sessions});
function signMobile(account,res){
 const token=randomUUID();
 sessions.set(token,{email:account.mobile,customerId:account.customerId,staff:false,expires:Date.now()+28800000});
 res.setHeader("Set-Cookie","fx="+token+"; Path=/; HttpOnly; SameSite=Lax; Max-Age=28800"+(origin.startsWith("https:")?"; Secure":""));
}
async function auth(b, ip) {
  const email = field(b.email).toLowerCase(),
    pw = field(b.password);
  check(
    /^\S+@\S+\.\S+$/.test(email) && pw.length >= 10,
    "Use a valid email and at least 10 password characters",
  );
  const count = attempts.get(ip) || 0;
  check(count < 25, "Try again in a few minutes");
  attempts.set(ip, count + 1);
  const staff = email === admin;
  const id = "user:" + email;
  let u = await get(id);
  if (staff) {
    check(
      b.action === "login" &&
        env.ADMIN_PASSWORD &&
        timingSafeEqual(
          createHash("sha256").update(pw).digest(),
          createHash("sha256").update(env.ADMIN_PASSWORD).digest(),
        ),
      "Check admin settings or credentials",
    );
  } else if (b.action === "register") {
    check(!u, "Email unavailable");
    const salt = randomBytes(16).toString("hex");
    u = await save("user", {
      id,
      email,
      salt,
      hash: scryptSync(pw, salt, 64).toString("hex"),
    });
  } else
    check(
      u &&
        !u.disabled &&
        timingSafeEqual(scryptSync(pw, u.salt, 64), Buffer.from(u.hash, "hex")),
      "Invalid login",
    );
  const token = randomUUID();
  sessions.set(token, { email, staff, expires: Date.now() + 28800000 });
  return token;
}
setInterval(() => {
  attempts.clear();
  for (const [id, u] of sessions)
    if (u.expires < Date.now()) sessions.delete(id);
}, 300000);
async function update(j, event) {
  j.history.push({ event, at: stamp() });
  await save("job", j);
  const text =
    "FIXTRIX " +
    j.id +
    " â€¢ " +
    event +
    " â€¢ " +
    j.slot +
    " Pacific. " +
    origin +
    "/tracking";
  for (const channel of [
    ...(channels.email && j.email ? ["email"] : []),
    ...(channels.sms && j.sms ? ["sms"] : []),
    ...(channels.whatsapp && j.whatsapp ? ["whatsapp"] : []),
  ])
    await save("notice", {
      id: randomUUID(),
      channel,
      booking:j.id,
      to: channel === "email" ? j.email : j.phone,
      text,
      tries: 0,
    });
  return { id: j.id };
}
let sending = false;
async function deliver() {
  if (sending || !Object.values(channels).some(Boolean)) return;
  sending = true;
  try {
    for (const n of await all("notice")) {
      if (n.tries >= 5) continue;
      const email = n.channel === "email",
        wa = n.channel === "whatsapp";
      const from = wa ? env.WHATSAPP_FROM : env.SMS_FROM;
      if (
        email
          ? !(env.RESEND_KEY && env.EMAIL_FROM)
          : !(env.TWILIO_SID && env.TWILIO_TOKEN && from)
      )
        continue;
      try {
        const response = await fetch(
          email
            ? "https://api.resend.com/emails"
            : "https://api.twilio.com/2010-04-01/Accounts/" +
                env.TWILIO_SID +
                "/Messages.json",
          {
            method: "POST",
            signal: AbortSignal.timeout(10000),
            headers: email
              ? {
                  Authorization: "Bearer " + env.RESEND_KEY,
                  "Idempotency-Key":n.id,
                  "Content-Type": "application/json",
                }
              : {
                  Authorization:
                    "Basic " +
                    Buffer.from(
                      env.TWILIO_SID + ":" + env.TWILIO_TOKEN,
                    ).toString("base64"),
                },
            body: email
              ? JSON.stringify({
                  from: env.EMAIL_FROM,
                  to: n.to,
                  subject: "FIXTRIX repair update",
                  text: n.text,
                })
              : new URLSearchParams({
                  To: (wa ? "whatsapp:" : "") + n.to,
                  From: from,
                  Body: n.text,
                }),
          },
        );
        if (response.ok) {
          const receipt=await response.json();
          check(email?receipt.id:receipt.sid);
          await save("noticeReceipt",{id:"receipt:"+n.id,channel:n.channel,booking:n.booking,at:stamp()});
          await remove(n.id);
          continue;
        }
      } catch {}
      n.tries++;
      await save("notice", n);
    }
  } finally {
    sending = false;
  }
}
const paid = (j) => Math.round(j.payments.reduce((s, p) => s + p.cents, 0));
const due = (j) => Math.round((j.quote ?? j.estimate) * 100) - paid(j);
const locks = new Set();
async function sync(j) {
  if (!j.checkout || locks.has(j.id)) return;
  locks.add(j.id);
  try {
    const session = await stripe.checkout.sessions.retrieve(j.checkout);
    if (session.payment_status === "paid") {
      check(session.currency==="usd"&&(!j.checkoutCents||j.checkoutCents===session.amount_total)&&session.payment_intent&&session.id===j.checkout);
      if(j.payments.some(p=>p.id===session.payment_intent)){
        delete j.checkout;
        await save("job",j);
        return;
      }
      j.payments.push({
        id: session.payment_intent,
        cents: session.amount_total,
        at: stamp(),
      });
      delete j.checkout;
      await update(j, "Payment received $" + session.amount_total / 100);
    } else if (session.status === "expired") {
      delete j.checkout;
      await save("job", j);
    }
  } finally {
    locks.delete(j.id);
  }
}
async function tick() {
  for (const row of await jobList()) {
    if (!row.checkout && row.status !== "Confirmed") continue;
    const j = db ? await get(row.id) : row;
    if (j.checkout && stripe) await sync(j).catch(() => {});
    if (
      j.status === "Confirmed" &&
      j.slot.startsWith(day(1)) &&
      j.reminded !== j.slot
    ) {
      j.reminded = j.slot;
      await update(j, "Appointment tomorrow");
    }
  }
  for(const row of await all("limit"))if(row.until<Date.now()&&(await get(row.id))?.until<Date.now())await remove(row.id);
  await deliver();
}
// Keep read-modify-write operations ordered on the local test server.
let pending = Promise.resolve();
function run(task) {
  if (!uri) return task();
  const result = pending.then(task);
  pending = result.catch(() => {});
  return result;
}
setInterval(
  () => run(tick).catch(() => console.error("Background update failed")),
  60000,
);
function ownsRepair(u, j) {
  return u.staff || (j.customerId ? j.customerId===u.customerId : u.customerId ? false : j.guestId ? j.guestId === u.guestId : !u.guestId && j.email === u.email);
}
const guestId = token => createHash("sha256").update(token).digest("hex");
async function snapshot(u) {
  const jobs = await jobList();
  const base = {
    studio: await settings(),
    services: await all("service"),
    slots: await slots(),
    reviews: jobs.filter((j) => j.published).map((j) => j.review),
    pinRecovery:mobile.recovery,
    payments: !!stripe,
    channels,
  };
  if (!u) return base;
  Object.assign(base, {
    email: u.email,
    staff: u.staff,
    mobile:u.customerId?u.email:undefined,
    guest: !!u.guestId,
    jobs: jobs
      .filter((j) => ownsRepair(u, j))
      .map((row) => {
        const j = db ? get(row.id) : row;
        if (u.staff && j.photo) {
          j.hasPhoto = true;
          delete j.photo;
        }
        delete j.assignment;
        if(!u.staff)delete j.internalNotes;
        return { ...j, trip: tracking(j, u.staff) };
      }),
  });
  if (u.staff)
    Object.assign(base, {
      seo: seo.pages(),
      customers: (await all("user")).map(({ email, disabled,customerId,mobile }) => ({
        customerId,mobile,
        email,
        disabled,
      })),
      items: await all("item"),
      alerts:(await all("notice")).map(({booking,channel,tries})=>({booking,channel,tries})),
      receipts:(await all("noticeReceipt")).slice(-30).reverse(),
      pending: (await all("notice")).length,
      integrations: {
        Stripe: !!stripe,
        "Stripe webhook":!!(stripe&&env.STRIPE_WEBHOOK_SECRET),
        "PIN recovery":mobile.recovery,
        Email: !!(env.RESEND_KEY && env.EMAIL_FROM),
        SMS: !!(env.TWILIO_SID && env.TWILIO_TOKEN && env.SMS_FROM),
        WhatsApp: !!(env.TWILIO_SID && env.TWILIO_TOKEN && env.WHATSAPP_FROM),
      },
    });
  return base;
}
const sessionToken = req => req.headers.cookie?.match(/(?:^|; *)fx=([^;]+)/)?.[1];
async function userFor(req) {
  const token = sessionToken(req);
  let u = sessions.get(token);
  if (u && (u.expires < Date.now() || (await get("user:" + u.email))?.disabled))
    u = null;
  const guest = token?.match(/^guest-(\d{13})-[a-f0-9]{64}$/);
  if (guest && Number(guest[1]) > Date.now()) {
    const id = guestId(token);
    const last = (await jobList()).find(j => j.guestId === id);
    if (last) u = { guestId: id, email: last.email, staff: false };
  }
  return u;
}
async function api(b, req, res, image) {
  const peer = req.socket.remoteAddress;
  const forwarded = req.headers["x-forwarded-for"]?.split(",").at(-1).trim();
  const ip = env.TRUST_LOCAL_PROXY === "1" && peer === "127.0.0.1" && isIP(forwarded)
    ? forwarded : peer;
  const a = b.action, token = sessionToken(req);
  let u = await userFor(req);
  if (image) check(u?.staff);
  if (a === "state") return snapshot(u);
  if (a === "riderLogin") {
    const key = "rider:" + ip;
    const count = attempts.get(key) || 0;
    check(count < 25, "Try again in a few minutes");
    for (const id of trips.keys()) {
      const t = activeTrip(id);
      if(t&&t.password===b.password){
        const token=randomBytes(32).toString("hex"),job=await get(id);
        check(activeTrip(id)===t&&moving.includes(job.status));
        job.assignment.digest=tripDigest(token);
        await save("job",job);
        t.digest=job.assignment.digest;
        return {id,token};
      }
    }
    attempts.set(key, count + 1);
    check(false, "Incorrect or expired assignment password");
  }
  if (["riderAccept", "riderInfo", "riderStop", "riderLocation"].includes(a))
    return riderApi(b);
  if (a === "logout") {
    sessions.delete(token);
    res.setHeader("Set-Cookie", "fx=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
    return {};
  }
  if(["pinLogin","pinSend","pinReset","enrollSend"].includes(a)){
    const {account}=await mobile.authenticate(b,ip);
    if(account)signMobile(account,res);
    return {};
  }
  if (["login", "register"].includes(a)) {
    const key = await auth(b, ip);
    res.setHeader(
      "Set-Cookie",
      "fx=" +
        key +
        "; Path=/; HttpOnly; SameSite=Lax; Max-Age=28800" +
        (origin.startsWith("https:") ? "; Secure" : ""),
    );
    return {};
  }
  const createMobile=a==="book"&&!u;
  if(a==="book"){
    const key="booking:"+ip;
    const count=attempts.get(key)||0;
    check(count<12,"Too many requests. Try again in a few minutes.");
    attempts.set(key,count+1);
  }
  if(createMobile)u={staff:false};
  check(u, "Please sign in again");
  const staff = u.staff;
  if (a === "follow") {
    const jobs = (await jobList()).filter((j) => ownsRepair(u, j));
    return jobs.map((j) => ({
      id: j.id,
      status: j.status,
      events: j.events ?? j.history.length,
      trip: tracking(j, staff),
    }));
  }
  if (staff && a === "seo") return seo.update(b,image);
  if (staff && a === "settings") {
    const start = Number(b.start),
      end = Number(b.end);
    check(
      Number.isInteger(start) &&
        Number.isInteger(end) &&
        start >= 0 &&
        start < end &&
        end <= 24,
      "Check opening hours",
    );
    const days = [0, 1, 2, 3, 4, 5, 6].filter(
      (i) => Array.isArray(b.days) && b.days.includes(String(i)),
    );
    check(days.length, "Choose at least one working day");
    const closures = String(b.closures || "")
      .split(/[\s,]+/)
      .filter(Boolean);
    check(
      closures.length <= 366 &&
        closures.every(
          (d) =>
            /^\d{4}-\d\d-\d\d$/.test(d) &&
            Number.isFinite(Date.parse(d)) &&
            new Date(d).toISOString().startsWith(d),
        ),
      "Enter closure dates as YYYY-MM-DD",
    );
    const phone = b.phone ? field(b.phone, 30) : "",
      email = b.email ? field(b.email) : "",
      address = b.address ? field(b.address) : "",
      instagram = b.instagram ? field(b.instagram) : "";
    check(!phone || /^\+?[\d ()-]{7,29}$/.test(phone), "Check phone number");
    check(!email || /^[^\s@?]+@[^\s@?]+\.[^\s@?]+$/.test(email), "Check email");
    check(
      !instagram ||
        /^https:\/\/(www\.)?instagram\.com\/[\w.]+\/?$/i.test(instagram),
      "Use your full Instagram profile URL",
    );
    await save("meta", {
      id: "studio",
      phone,
      email,
      address,
      instagram,
      start,
      end,
      days,
      closures,
    });
    return {};
  }
  if (staff && a === "customer") {
    const c = await get("user:" + field(b.email));
    check(c);
    c.disabled = !c.disabled;
    await save("user", c);
    for (const [k, s] of sessions) if (s.email === c.email) sessions.delete(k);
    return {};
  }
  if (staff && ["service", "item"].includes(a)) {
    const old = (await all(a)).find((x) => x.id === b.id);
    check(!b.id || old);
    if (b.delete) {
      check(old);
      await remove(old.id);
      return {};
    }
    const x = {
      id: old?.id || randomUUID(),
      title: field(b.title),
      description: field(b.description, 1000),
      amount: amount(b.amount),
      image: old?.image || "",
      at: old?.at || stamp(),
    };
    if (a === "item") {
      check(
        ["Expense", "Stock"].includes(b.type) &&
          Number.isInteger(+b.qty) &&
          +b.qty >= 0,
      );
      Object.assign(x, { qty: +b.qty, type: b.type });
    }
    check(!b.image || b.image === old?.image, "Use the file uploader");
    if (image) x.image = await media.store(a === "service" ? "general" : "repairs", x.id, image);
    await save(a, x);
    return {};
  }
  if (a === "book") {
    const description = b.description ?? b.otherIssue ?? "";
    check(typeof description === "string" && description.length <= 500, "Use up to 500 characters");
    const service =
      b.service === "other-repair"
        ? { title: "Other", amount: null }
        : (await all("service")).find((s) => s.id === b.service);
    check(
      service && b.authorized === true && !staff,
      "Choose a service and authorize inspection",
    );
    check(
      b.expectedAmount === undefined || b.expectedAmount === service.amount,
      "The price changed. Review the updated estimate before booking.",
    );
    check(
      (await slots()).includes(b.slot),
      "Time unavailable. Refresh and select another slot.",
    );
    check(["Drop-off", "Pickup"].includes(b.method));
    const j = {
      id: "FX-" + randomUUID().slice(0, 13).toUpperCase(),
      email: createMobile||u.customerId ? (b.email?field(b.email).toLowerCase():"") : u.email,
      name: field(b.name),
      phone: field(b.phone),
      device: field(b.device),
      model: field(b.model),
      storage: field(b.storage),
      ...(u.guestId ? { guestId: u.guestId } : {}),
      description: description.trim(),
      issue: service.title,
      estimate: service.amount,
      method: b.method,
      address: field(b.address, 300),
      destination: b.destination ? point(b.destination) : null,
      slot: b.slot,
      authorized: stamp(),
      sms: channels.sms && !!b.sms,
      whatsapp: channels.whatsapp && !!b.whatsapp,
      status: "Requested",
      payments: [],
      history: [],
      messages: [],
      qc: [],
    };
    check(/^\+?[0-9(). -]{7,30}$/.test(j.phone) && /^\d{7,15}$/.test(j.phone.replace(/\D/g, "")), "Check phone number");
    if(createMobile||u.customerId)j.phone=mobile.normalize(j.phone);
    if (j.sms || j.whatsapp)
      check(
        /^\+\d{9,15}$/.test(j.phone),
        "Use international phone format e.g. +12535550100",
      );
    check(!j.email||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(j.email),"Check the email address");
    let account;
    if(createMobile||u.customerId){
      if(createMobile){
        const result=await mobile.authenticate(b,ip);
        account=result.account;
        check((await slots()).includes(j.slot),"Time unavailable. Select another slot.");
        if(result.fresh)await save("user",account);
        j.customerId=account.customerId;
      }else{
        check(j.phone===u.email,"Use your registered mobile number");
        j.customerId=u.customerId;
      }
    }
    const result = await update(j, "Booking requested");
    if(account)signMobile(account,res);
    return result;
  }
  const j = typeof b.id === "string" && b.id.startsWith("FX-") ? await get(b.id) : null;
  check(j && ownsRepair(u, j) && !locks.has(j.id), "Repair unavailable. Retry shortly.");
  if(staff&&a==="internalNote"){
    (j.internalNotes??=[]).push({at:stamp(),text:field(b.text,1000)});
    await save("job",j);
    return {};
  }
  if (staff && a === "inspectionPhoto") return { photo: j.photo };
  const early = ["Requested", "Confirmed"].includes(j.status);
  if(j.status==="Ready"&&a==="requestDelivery"&&!staff){
    check(j.delivery!=="Requested"&&j.address,"Contact the shop about delivery.");
    j.delivery="Requested";
    return update(j,"Delivery requested");
  }
  if(j.status==="Ready"&&staff&&a==="rejectDelivery"){
    check(j.delivery==="Requested"||j.method==="Pickup");
    j.delivery="Declined";
    return update(j,"Delivery declined. Contact the shop to arrange collection.");
  }
  if (staff && a === "dispatch") {
    const pickup = j.status === "Confirmed" && j.method === "Pickup";
    check(
      pickup || (j.status === "Ready" && (j.delivery==="Requested" || (j.method==="Pickup" && !j.delivery))) || moving.includes(j.status),
      "Approve the booking or finish repair first.",
    );
    check(j.address, "Missing customer address");
    const minutes = Number(b.minutes);
    check(
      Number.isInteger(minutes) && minutes >= 1 && minutes <= 480,
      "Enter 1–480 minutes",
    );
    j.rider = field(b.rider, 60);
    j.eta = new Date(Date.now() + minutes * 60000).toISOString();
    if(j.status==="Ready")j.delivery="Approved";
    if (!moving.includes(j.status)) j.status = pickup ? moving[0] : moving[1];
    const phone = field(b.riderPhone, 30).replace(/[ ()-]/g, "");
    check(/^\+?\d{7,15}$/.test(phone), "Enter the rider phone number");
    j.assignment={phone,expiry:Date.now()+8*3600000};
    trips.set(j.id,{...j.assignment,password:randomBytes(12).toString("hex")});
    return update(j, j.status + " · " + j.rider + " · ETA " + minutes + " min");
  }
  if (staff && a === "eta" && moving.includes(j.status)) {
    const minutes = Number(b.minutes);
    check(
      Number.isInteger(minutes) && minutes >= 1 && minutes <= 480,
      "Enter 1–480 minutes",
    );
    j.eta = new Date(Date.now() + minutes * 60000).toISOString();
    return update(j, "Updated arrival estimate · " + minutes + " min");
  }
  if (staff && a === "arrive" && moving.includes(j.status)) {
    check(activeTrip(j.id)?.accepted, "Rider must accept first");
    j.status =
      j.status === moving[0] ? "Arrived for pickup" : "Arrived for delivery";
    trips.delete(j.id);
    delete j.assignment;
    delete j.eta;
    return update(j, j.status);
  }
  if (
    staff &&
    a === "receive" &&
    (j.status === "Arrived for pickup" ||
      (j.status === "Confirmed" && j.method === "Drop-off"))
  ) {
    j.status = "Received";
    j.receivedAt = stamp();
    return update(j, "Device received");
  }
  if (
    staff &&
    a === "duration" &&
    ["Received", "Quoted", "Authorized", "Repairing"].includes(j.status)
  ) {
    const days = Number(b.daysToRepair);
    check(Number.isInteger(days) && days >= 1 && days <= 15, "Enter 1–15 days");
    j.daysToRepair = days;
    j.finishBy = day(days);
    return update(
      j,
      "Estimated completion " + j.finishBy + " · " + days + " days",
    );
  }
  if (a === "message") {
    j.messages.push({
      from: staff ? "FIXTRIX" : "Customer",
      text: field(b.text, 1000),
      at: stamp(),
    });
    return update(j, "Support message");
  }
  if (a === "review" && !staff && j.status === "Completed") {
    j.review = field(b.text, 500);
    j.published = false;
    await save("job",j);return {};
  }
  if (a === "publish" && staff && j.review) {
    j.published = !j.published;
    await save("job",j);return {};
  }
  if (a === "sync" && stripe) {
    await sync(j);
    return {};
  }
  if (
    a === "pay" &&
    stripe &&
    !staff &&
    !["Requested", "Rejected", "Cancelled", "Completed"].includes(j.status)
  ) {
    locks.add(j.id);
    try {
      if (j.checkout) {
        const s = await stripe.checkout.sessions.retrieve(j.checkout);
        check(s.url, "Refresh payment history");
        return { url: s.url };
      }
      const cents = j.approved ? due(j) : Math.min(2500 - paid(j), due(j));
      check(cents > 0, "No payment due");
      const s = await stripe.checkout.sessions.create({
        mode: "payment",
        payment_method_types: ["card"],
        customer_email: j.email || undefined,
        client_reference_id:j.id,
        invoice_creation: { enabled: true },
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "usd",
              unit_amount: cents,
              product_data: {
                name:
                  "FIXTRIX " + j.id + (j.approved ? " balance" : " deposit"),
              },
            },
          },
        ],
        success_url: origin + "/tracking?paid=" + j.id,
        cancel_url: origin + "/tracking",
      });
      j.checkout = s.id;
      j.checkoutCents=cents;
      await save("job", j);
      return { url: s.url };
    } finally {
      locks.delete(j.id);
    }
  }
  if (a === "expire" && stripe && j.checkout) {
    locks.add(j.id);
    try {
      const session = await stripe.checkout.sessions.expire(j.checkout);
      check(session.status === "expired", "Refresh payment history");
      delete j.checkout;
      await save("job", j);
      return {};
    } finally {
      locks.delete(j.id);
    }
  }
  check(!j.checkout, "Open checkout. Finish payment or close checkout first.");
  if (a === "refund" && staff) {
    const p = j.payments.find(
      (p) => p.id === b.payment && p.cents > 0 && !p.refunded,
    );
    check(p);
    if (p.id.startsWith("cash-")) {
      check(b.returned === true, "Confirm cash has been returned");
      p.refunded = true;
      j.payments.push({ id: "refund-" + p.id, cents: -p.cents, at: stamp() });
      return update(j, "Cash refund recorded");
    }
    check(stripe && p.id.startsWith("pi_"), "Check Stripe configuration");
    locks.add(j.id);
    try {
      const r = await stripe.refunds.create(
        { payment_intent: p.id },
        { idempotencyKey: "refund-" + p.id },
      );
      check(
        r.status === "succeeded",
        "Refund pending or failed. Verify in Stripe.",
      );
      p.refunded = true;
      j.payments.push({ id: r.id, cents: -p.cents, at: stamp() });
      return update(j, "Refund issued");
    } finally {
      locks.delete(j.id);
    }
  }
  if (a === "cancel" && early) j.status = "Cancelled";
  else if (a === "move" && early && (await slots()).includes(b.slot)) {
    j.slot = b.slot;
    j.status = "Requested";
  } else if (
    a === "approve" &&
    !staff &&
    j.status === "Quoted" &&
    b.quote === j.quote
  ) {
    j.approved = stamp();
    j.status = "Authorized";
  } else if (staff && a === "report") {
    j.condition = field(b.condition, 1000);
    check(!b.photo || b.photo === j.photo, "Use the file uploader");
    if (image) j.photo = await media.store("inspection", j.id, image);
    j.qc = ["Power", "Display", "Function"].filter((v) => b.qc?.includes(v));
    return update(j, "Inspection updated");
  } else if (staff && a === "status") {
    const next = {
      Requested: ["Confirmed", "Rejected"],
      Confirmed: ["Rejected"],
      Received: ["Quoted"],
      Quoted: ["Quoted", "Rejected"],
      Authorized: ["Repairing"],
      Repairing: ["Ready"],
      Ready: (j.method === "Drop-off" && !j.delivery || j.delivery==="Declined") ? ["Completed"] : [],
      "Arrived for delivery": ["Completed"],
    };
    check(next[j.status]?.includes(b.status), "Invalid status change");
    if (b.status === "Quoted") {
      check(j.finishBy, "Set the repair time first");
      check(j.condition, "Save the condition report first");
      j.quote = amount(b.quote);
    }
    if (b.status === "Ready")
      check(j.qc.length === 3, "Complete quality checks first");
    if (b.status === "Completed") {
      check(due(j) <= 0 || b.cash, "Confirm collection of remaining balance");
      if (due(j) > 0)
        j.payments.push({
          id: "cash-" + randomUUID(),
          at: stamp(),
          cents: due(j),
        });
      const anniversary = new Date(day(0));
      const month = anniversary.getUTCMonth();
      anniversary.setUTCFullYear(anniversary.getUTCFullYear() + 1);
      if (anniversary.getUTCMonth() !== month) anniversary.setUTCDate(0);
      j.warranty = anniversary.toISOString().slice(0, 10);
      const issuedAt = stamp();
      if (j.status === "Arrived for delivery") j.deliveredAt = issuedAt;
      j.invoice = {
        number: "INV-" + j.id,
        issuedAt,
        customer: j.name,
        email: j.email,
        device: [j.model, j.storage].filter(Boolean).join(" "),
        service: j.issue,
        totalCents: Math.round(j.quote * 100),
        paidCents: paid(j),
        warranty: j.warranty,
      };
    }
    j.status = b.status;
    if (j.deliveredAt) return update(j, "Delivered · repair complete");
  } else check(false, "This action is unavailable");
  return update(j, j.status + (j.status === "Quoted" ? " $" + j.quote : ""));
}

// The VPS uses lowercase directories. Support the original release layout too.
const frontendRoot = existsSync("../frontend/dist") ? "../frontend/dist" : "../Frontend/dist";
const adminPage = existsSync("../admin/index.html") ? "../admin/index.html" : "../Admin/index.html";
const seo = await createSEO({get,save,all,jobList,settings,check,media,frontendRoot,env,releaseId});
http
  .createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    try {
      const url = new URL(req.url, origin);
      const path = url.pathname;
      if (/^\/(admin|account|portal|api|rider|healthz|customer\.html)(\/|$)/i.test(path))
        res.setHeader("X-Robots-Tag","noindex, nofollow, noarchive");
      if (["GET","HEAD"].includes(req.method) && await seo.serve(req,res,url)) return;
      if (path === "/healthz" && req.method === "GET") {
        check(await get("seed"), "Database not ready");
        res.setHeader("Content-Type","application/json");
        res.end(JSON.stringify({ok:true, release:releaseId}));
        return;
      }
      if (path === "/rider" || path === "/rider/") {
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Referrer-Policy", "no-referrer");
        res.setHeader("Permissions-Policy", "geolocation=(self)");
        res.end(readFileSync("rider.html"));
        return;
      }
      if (path.startsWith("/media/") && req.method === "GET") {
        if (!path.startsWith("/media/general/")) res.setHeader("X-Robots-Tag","noindex");
        await media.serve(path, await userFor(req), id=>id.startsWith("seo-")?seo.lookupImage(id):get(id), ownsRepair, res);
        return;
      }
      if(path==="/api/stripe/webhook"){
        check(req.method==="POST"&&(stripe||env.TEST_MODE)&&env.STRIPE_WEBHOOK_SECRET);
        const chunks=[];let size=0;
        for await(const chunk of req){size+=chunk.length;check(size<=512000);chunks.push(chunk)}
        let event;
        try{event=Stripe.webhooks.constructEvent(Buffer.concat(chunks),req.headers["stripe-signature"],env.STRIPE_WEBHOOK_SECRET)}
        catch{check(false,"Invalid signature")}
        if(["checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.async_payment_failed","checkout.session.expired"].includes(event.type)){
          const session=event.data.object;
          await run(async()=>{
            const row=(await jobList()).find(j=>j.checkout===session.id);
            if(!row)return;
            const job=await get(row.id);
            if(job.checkout!==session.id)return;
            if(event.type==="checkout.session.async_payment_failed"){
              delete job.checkout;
              await update(job,"Payment failed. Please retry.");
            }else await sync(job);
          });
        }
        res.end("ok");return;
      }
      if (path === "/api") {
        if (/^multipart\/form-data;/i.test(req.headers["content-type"] || "")) {
          res.setHeader("Content-Type", "application/json");
          check(req.method === "POST" && req.headers.origin === origin && (await userFor(req))?.staff);
          const { data, image } = await media.receive(req, res);
          res.end(JSON.stringify(await run(() => api(data, req, res, image))));
          return;
        }
        res.setHeader("Content-Type", "application/json");
        check(
          req.method === "POST" &&
            req.headers["content-type"]?.split(";")[0].trim().toLowerCase() === "application/json" &&
            (!req.headers.origin || req.headers.origin === origin),
          "Use " + origin,
        );
        let body = "",
          size = 0;
        req.setEncoding("utf8");
        for await (const c of req) {
          size += Buffer.byteLength(c);
          check(size < 1600000, "Upload too large");
          body += c;
        }
        res.end(
          JSON.stringify(await run(() => api(JSON.parse(body), req, res))),
        );
        return;
      }
      const isAdmin = path === "/admin" || path === "/admin/";
      if (
        ["/portal", "/account"].includes(
          path.replace(/\/$/, ""),
        )
      ) {
        res.writeHead(302, {
          Location: "/customer.html" + new URL(req.url, origin).search,
        });
        res.end();
        return;
      }
      const file = isAdmin ? adminPage : frontendRoot + path;
      if ((!isAdmin && path !== "/customer.html" && !/^\/(?:assets\/[\w.-]+\.(?:js|css|svg|woff2|png|jpg)|[\w-]+\.svg)$/.test(path)) || !existsSync(file)) {
        res.writeHead(404, {"Content-Type":"text/plain; charset=utf-8","X-Robots-Tag":"noindex"});
        res.end("Page not found");
        return;
      }
      check(
        isAdmin ||
          resolve(file).startsWith(
            resolve(frontendRoot) +
              (process.platform === "win32" ? "\\" : "/"),
          ),
      );
      const type = {
        ".html": "text/html; charset=utf-8",
        ".woff2": "font/woff2",
        ".css": "text/css",
        ".js": "text/javascript",
        ".svg": "image/svg+xml",
        ".png": "image/png",
        ".jpg": "image/jpeg",
      }[extname(file)];
      check(type);
      res.setHeader("Content-Type", type);
      res.end(readFileSync(file));
    } catch (e) {
      res.statusCode = 400;
      res.end(
        JSON.stringify({
          error: e.public
            ? e.message
            : "Request failed. Check inputs or provider configuration.",
        }),
      );
    }
  })
  .listen(port, env.HOST || "127.0.0.1", () => console.log(origin));
async function archive() {
  if (!db) return;
  const disk = statfsSync(data);
  const size = statSync(data + "/shop.db").size;
  if (disk.bavail * disk.bsize < size + 2 * 1024 ** 3) {
    console.error("Backup skipped due to low disk space. Check storage and copy the database off-site.");
    return;
  }
  await backup(db, data + "/backup-" + new Date().getUTCDay() + ".db");
}
archive().catch(console.error);
setInterval(() => archive().catch(console.error), 86400000);
