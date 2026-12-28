import bcrypt from "bcryptjs";
import { one, run, tx, token, dir } from "../server/db.js";
import { validateSite } from "../server/crawl.js";
import { saveSite } from "../server/sites.js";
import { schedule, work } from "../server/worker.js";
import { writeFileSync } from "node:fs";
import path from "node:path";
const email = "reviewer@flowpilot.test";
let user = one("SELECT * FROM users WHERE email=?", email);
if (!user) {
  const pass = token().slice(0, 18);
  run(
    "INSERT INTO users(email,name,password,plan) VALUES(?,?,?,'Pro')",
    email,
    "Assessment reviewer",
    await bcrypt.hash(pass, 12),
  );
  writeFileSync(path.join(dir, "reviewer.txt"), email + "\n" + pass + "\n", {
    mode: 0o600,
  });
  user = one("SELECT * FROM users WHERE email=?", email);
}
for (const url of process.argv.slice(2).length
  ? process.argv.slice(2)
  : ["https://example.com/", "https://www.iana.org/"]) {
  const normalized = await validateSite(url);
  if (!one("SELECT id FROM sites WHERE user=? AND url=?", user.id, normalized))
    tx(() =>
      saveSite(user.id, {
        name: new URL(normalized).hostname,
        url: normalized,
        minutes: 1440,
        active: true,
      }),
    );
}
schedule();
while (await work()) {}
while (await work(true)) {}
console.log("Reviewer credentials file:", path.join(dir, "reviewer.txt"));
