
const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
if (ADMIN_EMAIL !== "admin@fixtrix.test")
  throw Error("Expected local test account");
console.log("Email", ADMIN_EMAIL);
console.log("Password", ADMIN_PASSWORD);
