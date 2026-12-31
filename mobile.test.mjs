import { mobileAccounts } from "./mobile.mjs";
import assert from "node:assert/strict";
const sessions = new Map(),
  rows = new Map();
let approved = false;
const opts = {
  env: {
    TWILIO_SID: "local",
    TWILIO_TOKEN: "local",
    TWILIO_VERIFY_SID: "local",
  },
  check: assert.ok,
  get: (id) => rows.get(id),
  save: (_, v) => rows.set(v.id, v),
  sessions,
  request: async (url, { body }) => {
    assert.equal(body.get("To"), "+12535550101");
    return Response.json({
      status: url.endsWith("/Verifications")
        ? "pending"
        : approved
          ? "approved"
          : "denied",
    });
  },
};
const { authenticate } = mobileAccounts(opts);
const phone = "2535550101",
  pin = "012345";
for (const invalid of ["12345", "1234567", "abcdef", 123456])
  await assert.rejects(
    mobileAccounts({...opts,get:()=>null,save:()=>{}}).authenticate(
      { action: "book", phone, pin: invalid },
      "a",
    ),
  );
const enroll={action:"book",phone,pin,code:"123456"};
await assert.rejects(mobileAccounts({...opts,env:{}}).authenticate(enroll,"a"));
rows.clear();
await assert.rejects(authenticate(enroll,"a"));
await assert.rejects(mobileAccounts(opts).authenticate(enroll,"b"));
assert.ok(!rows.has("user:"+phone));
rows.clear();
approved=true;
const {account}=await authenticate(enroll,"a");
approved=false;
assert.ok(
  !("pin" in account) && account.hash !== pin && account.hash.length === 128,
);
rows.set(account.id, account);
sessions.set("old", { email: account.mobile });
await authenticate({ action: "pinSend", phone }, "a");
const reset = { action: "pinReset", phone, code: "123456", pin: "007654" };
await assert.rejects(authenticate(reset, "a"));
assert.equal(rows.get(account.id).hash, account.hash);
for(const row of rows.values())if(row.next)row.next=0;
approved = true;
await mobileAccounts(opts).authenticate(reset, "a");
assert.equal(sessions.size, 0);
assert.notEqual(rows.get(account.id).hash, account.hash);
assert.equal(
  (await authenticate({ action: "pinLogin", phone, pin: reset.pin }, "a"))
    .account.customerId,
  account.customerId,
);
console.log(
  "PIN format, salted hashing, simulated Verify rejection, reset and session invalidation passed",
);
