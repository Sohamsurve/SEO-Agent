import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomBytes, createHash } from "node:crypto";

if (process.loadEnvFile) {
  try {
    process.loadEnvFile(".env");
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
}
export const dir = path.resolve(process.env.DATA_DIR || "data");
mkdirSync(dir, { recursive: true, mode: 0o700 });
export const db = new DatabaseSync(path.join(dir, "flowpilot.sqlite"));
db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,password TEXT NOT NULL,role TEXT DEFAULT 'user',disabled INTEGER DEFAULT 0,plan TEXT DEFAULT 'Free',billing TEXT DEFAULT 'active',customer TEXT UNIQUE,version INTEGER DEFAULT 0,reset TEXT,expires INTEGER);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,user INTEGER REFERENCES users(id),family TEXT NOT NULL,expires INTEGER NOT NULL,used INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS sites(id INTEGER PRIMARY KEY,user INTEGER REFERENCES users(id),name TEXT,url TEXT,minutes INTEGER,active INTEGER DEFAULT 1,due INTEGER,revision INTEGER DEFAULT 1,UNIQUE(user,url));
CREATE INDEX IF NOT EXISTS due_sites ON sites(active,due);
CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY,site INTEGER REFERENCES sites(id) ON DELETE CASCADE,revision INTEGER,slot INTEGER,status TEXT,tries INTEGER DEFAULT 0,ready INTEGER,lease TEXT,started INTEGER,finished INTEGER,error TEXT,report TEXT,ai TEXT,ai_status TEXT DEFAULT 'ineligible',ai_tries INTEGER DEFAULT 0,ai_ready INTEGER DEFAULT 0,ai_lease TEXT,UNIQUE(site,revision,slot));
CREATE INDEX IF NOT EXISTS ready_runs ON runs(status,ready);
CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,user INTEGER REFERENCES users(id),plan TEXT,state TEXT,created INTEGER);
CREATE TABLE IF NOT EXISTS razorpay_subscriptions(user INTEGER PRIMARY KEY REFERENCES users(id),reference TEXT UNIQUE NOT NULL,subscription TEXT UNIQUE,created INTEGER NOT NULL,revision INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,user INTEGER REFERENCES users(id),plan TEXT,created INTEGER,done INTEGER DEFAULT 0);`);
export const one = (q, ...args) => db.prepare(q).get(...args);
export const all = (q, ...args) => db.prepare(q).all(...args);
export const run = (q, ...args) => db.prepare(q).run(...args);
export function tx(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
export const token = () => randomBytes(32).toString("hex");
export const hash = (s) => createHash("sha256").update(s).digest("hex");
function localSecret() {
  const file = path.join(dir, "session.key");
  try {
    writeFileSync(file, token(), { flag: "wx", mode: 0o600 });
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
  }
  return readFileSync(file, "utf8");
}
export const secret = process.env.APP_SECRET || localSecret();
export const plans = {
  Free: { limit: 1, min: 1440 },
  Pro: { limit: 10, min: 60 },
  Business: { limit: Infinity, min: 15 },
};
export const publicUser = (id) =>
  one(
    "SELECT id,email,name,role,plan,billing,disabled FROM users WHERE id=?",
    id,
  );
export const siteFor = (id, user) =>
  one("SELECT * FROM sites WHERE id=? AND user=?", id, user) ||
  fail(404, "Website not found.");
export function cancelRuns(id) {
  run(
    "UPDATE runs SET status='cancelled',finished=?,lease=NULL,error='Monitoring settings changed' WHERE site=? AND status IN ('queued','running','retry')",
    Date.now(),
    id,
  );
  run(
    "UPDATE runs SET ai_status='cancelled',ai_lease=NULL WHERE site=? AND ai_status IN ('queued','running','retry')",
    id,
  );
}
export function syncPlan(id, plan, state, event, stamp = Date.now()) {
  if (one("SELECT id FROM events WHERE id=?", event)) return;
  run("INSERT INTO events VALUES(?,?,?,?,?)", event, id, plan, state, stamp);
  const effective = state === "active" ? plan : "Free";
  run("UPDATE users SET plan=?,billing=? WHERE id=?", effective, state, id);
  const { limit, min } = plans[effective];
  all("SELECT * FROM sites WHERE user=? AND active=1 ORDER BY id", id).forEach(
    (s, index) => {
      if (index >= limit || s.minutes < min) {
        run(
          "UPDATE sites SET active=?,minutes=?,revision=revision+1,due=? WHERE id=?",
          Number(index < limit),
          Math.max(min, s.minutes),
          Date.now() + min * 60000,
          s.id,
        );
        cancelRuns(s.id);
      }
    },
  );
  if (effective === "Free")
    run(
      "UPDATE runs SET ai_status='ineligible',ai_lease=NULL WHERE site IN (SELECT id FROM sites WHERE user=?) AND ai_status IN ('queued','running','retry')",
      id,
    );
}
