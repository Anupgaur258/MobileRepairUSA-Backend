import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
const derive = promisify(scrypt);
const denied =
  "Unable to sign in. Check your mobile and PIN or try again later.";
export function mobileAccounts({
  env,
  get,
  all = async () => [],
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
  const limitId=key=>"limit:"+createHash("sha256").update(key).digest("hex");
  async function throttle(key,max,delay){
    const id=limitId(key), now=Date.now();
    let v=await get(id);
    if(!v||now>=v.until)v={id,count:0,next:0,until:now+900000};
    check(now>=v.next&&v.count<max,denied);
    v.next=now+delay*2**Math.min(v.count++,8);
    await save("limit",v);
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
  const busy=new Set();
  const pinReservations=new Set();
  async function requireUniquePin(pin, exceptId) {
    const key=createHash("sha256").update(pin).digest("hex");
    check(!pinReservations.has(key),"That PIN is already being set. Choose another six-digit PIN.");
    pinReservations.add(key);
    try {
      for (const account of await all("user")) {
        if (account.id===exceptId || !account.mobile || account.disabled || !account.salt || !account.hash) continue;
        const derived=await derive(pin,account.salt,64,{N:131072,r:8,p:1,maxmem:192*1024*1024});
        const stored=Buffer.from(account.hash,"hex");
        check(stored.length!==derived.length||!timingSafeEqual(derived,stored),"That PIN is already in use. Choose a different six-digit PIN.");
      }
    } finally { pinReservations.delete(key); }
  }
  async function authenticate(b, ip) {
    const sending=["pinSend","enrollSend"].includes(b.action);
    const reset=b.action==="pinReset";
    const phone=normalize(b.phone);
    const gate=sending?"send:":reset?"reset-code:":"login:";
    const keys=["ip:"+ip,"phone:"+phone];
    check(keys.every(k=>!busy.has(k)),denied);
    keys.forEach(k=>busy.add(k));
    try{
      await throttle((sending?"send-ip:":"pin-ip:")+ip,sending?10:20,0);
      await throttle(gate+phone,sending?3:5,sending?60000:1500);
      const id = "user:" + phone;
      const old = await get(id);
      if(sending){
        check(recovery,"SMS verification unavailable. Contact FIXTRIX.");
        if(b.action==="enrollSend"||old?.mobile&&!old.disabled){
          const sent=await verify(phone).catch(()=>false);
          if(b.action==="enrollSend")check(sent,"Unable to request an SMS code. Retry later.");
        }
        return {};
      }
      check(
        typeof b.pin === "string" && /^\d{6}$/.test(b.pin),
        "Enter a six-digit PIN.",
      );
      if(reset||(!old&&b.action==="book")){
        check(recovery,"SMS verification unavailable. Contact FIXTRIX.");
        check(
          (!reset||old?.mobile&&!old.disabled)&&
            typeof b.code === "string" &&
            /^\d{4,10}$/.test(b.code) &&
            (await verify(phone, b.code).catch(() => false)),
          denied,
        );
        await requireUniquePin(b.pin,reset?id:undefined);
      }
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
        await requireUniquePin(b.pin,old.id);
      } else {
        check(reset || b.action === "book", denied);
        account = {
          id,
          email: phone,
          mobile: phone,
          verifiedAt:new Date().toISOString(),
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
      await save("limit",{id:limitId("login:"+phone),until:0});
      return { account, fresh: !old };
    } finally {
      keys.forEach(k=>busy.delete(k));
    }
  }
  async function authenticatePinOnly(b, ip) {
    check(typeof b.pin === "string" && /^\d{6}$/.test(b.pin), "Enter your six-digit PIN.");
    await throttle("pin-only-ip:" + ip, 8, 2000);
    const matches = [];
    for (const account of await all("user")) {
      if (!account.mobile || account.disabled || !account.salt || !account.hash) continue;
      const hash = await derive(b.pin, account.salt, 64, {
        N: 131072,
        r: 8,
        p: 1,
        maxmem: 192 * 1024 * 1024,
      });
      const stored = Buffer.from(account.hash, "hex");
      if (stored.length === hash.length && timingSafeEqual(hash, stored)) matches.push(account);
    }
    check(matches.length === 1, denied);
    return { account: matches[0] };
  }
  return { authenticate, authenticatePinOnly, recovery, normalize };
}
