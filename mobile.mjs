import { randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
const derive = promisify(scrypt);
const denied =
  "Unable to sign in. Check your mobile and PIN or try again later.";
export function mobileAccounts({
  env,
  get,
  save,
  check,
  sessions,
  request = fetch,
}) {
  const recovery = !!(
    env.TWILIO_SID &&
    env.TWILIO_TOKEN &&
    env.TWILIO_VERIFY_SID
  );
  const limits = new Map();
  setInterval(() => {
    for (const [key, v] of limits) if (v.until < Date.now()) limits.delete(key);
  }, 60000).unref();
  function throttle(key, max, delay) {
    const now = Date.now();
    let v = limits.get(key);
    if (!v || now >= v.until) v = { count: 0, next: 0, until: now + 900000 };
    check(now >= v.next && v.count < max, denied);
    v.next = now + delay * 2 ** Math.min(v.count++, 8);
    limits.set(key, v);
  }
  function normalize(value) {
    check(typeof value === "string" && value.length <= 30, denied);
    let number = value.replace(/[(). -]/g, "");
    if (/^\d{10}$/.test(number)) number = "+1" + number;
    if (/^1\d{10}$/.test(number)) number = "+" + number;
    check(/^\+[1-9]\d{8,14}$/.test(number), denied);
    return number;
  }
  async function verify(phone, code) {
    const response = await request(
      "https://verify.twilio.com/v2/Services/" +
        encodeURIComponent(env.TWILIO_VERIFY_SID) +
        (code ? "/VerificationCheck" : "/Verifications"),
      {
        method: "POST",
        signal: AbortSignal.timeout(8000),
        headers: {
          Authorization:
            "Basic " +
            Buffer.from(env.TWILIO_SID + ":" + env.TWILIO_TOKEN).toString(
              "base64",
            ),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          To: phone,
          ...(code ? { Code: code } : { Channel: "sms" }),
        }),
      },
    );
    return (
      response.ok &&
      (await response.json()).status === (code ? "approved" : "pending")
    );
  }
  let busy = false;
  async function authenticate(b, ip) {
    const reset = ["pinSend", "pinReset"].includes(b.action);
    check(
      !reset || recovery,
      "SMS reset unavailable. Contact FIXTRIX for help.",
    );
    throttle((reset ? "reset:" : "pin:") + ip, reset ? 10 : 20, 0);
    const phone = normalize(b.phone);
    const gate =
      b.action === "pinSend" ? "send:" : reset ? "reset-code:" : "login:";
    throttle(
      gate + phone,
      b.action === "pinSend" ? 3 : 5,
      b.action === "pinSend" ? 60000 : 1500,
    );
    check(!busy, denied);
    busy = true;
    try {
      const id = "user:" + phone;
      const old = await get(id);
      if (b.action === "pinSend") {
        if (old?.mobile && !old.disabled)
          await verify(phone).catch(() => false);
        return {};
      }
      check(
        typeof b.pin === "string" && /^\d{6}$/.test(b.pin),
        "Enter a six-digit PIN.",
      );
      if (reset)
        check(
          old?.mobile &&
            !old.disabled &&
            typeof b.code === "string" &&
            /^\d{4,10}$/.test(b.code) &&
            (await verify(phone, b.code).catch(() => false)),
          denied,
        );
      const salt = (!reset && old?.salt) || randomBytes(16).toString("hex");
      const hash = await derive(b.pin, salt, 64, {
        N: 131072,
        r: 8,
        p: 1,
        maxmem: 192 * 1024 * 1024,
      });
      let account = old;
      if (!reset && old) {
        check(
          old.mobile &&
            !old.disabled &&
            timingSafeEqual(hash, Buffer.from(old.hash, "hex")),
          denied,
        );
      } else {
        check(reset || b.action === "book", denied);
        account = {
          id,
          email: phone,
          mobile: phone,
          customerId: old?.customerId || randomUUID(),
          salt,
          hash: hash.toString("hex"),
        };
        if (reset) {
          await save("user", account);
          for (const [key, s] of sessions)
            if (s.email === phone) sessions.delete(key);
        }
      }
      limits.delete("login:" + phone);
      return { account, fresh: !old };
    } finally {
      busy = false;
    }
  }
  return { authenticate, recovery, normalize };
}
