import { run } from "../server/db.js";
const email = process.argv[2]?.trim().toLowerCase();
if (!email) throw Error("Usage: npm run admin -- existing-account@example.com");
if (
  !run("UPDATE users SET role='admin',version=version+1 WHERE email=?", email)
    .changes
)
  throw Error("Register this account first.");
console.log("Administrator role granted. Sign in again.");
