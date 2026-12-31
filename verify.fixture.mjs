// Loaded exclusively by test.mjs in its disposable subprocess.
import assert from "node:assert/strict";
assert.equal(process.env.TEST_MODE,"yes");
assert.match(process.env.DATA_DIR,/^data\/test-/);
globalThis.fetch=async(url,{body})=>{
 assert.ok(url.startsWith("https://verify.twilio.com/"));
 return Response.json({status:url.endsWith("/Verifications")?"pending":body.get("Code")==="321654"?"approved":"denied"});
};
