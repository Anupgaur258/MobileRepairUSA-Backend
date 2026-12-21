import { Secret } from "otpauth";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
const email = process.argv[2] || "owner@fixtrix.local";
if (!/^[a-z0-9._+-]+@[a-z0-9.-]+$/i.test(email))
  throw Error("Enter an email address");
writeFileSync(
  ".env",
  [
    "ADMIN_EMAIL=" + email,
    "ADMIN_PASSWORD=" + randomBytes(24).toString("base64url"),
    "ADMIN_TOTP=" + new Secret({ size: 20 }).base32,
    "",
  ].join("\n"),
  { flag: "wx", mode: 0o600 },
);
console.log(
  "New credentials in Backend/.env. Add ADMIN_TOTP to your authenticator as a time-based key.",
);
