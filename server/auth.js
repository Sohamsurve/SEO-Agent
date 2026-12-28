import { appendFileSync } from "node:fs";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import {
  one,
  all,
  run,
  tx,
  fail,
  secret,
  token,
  hash,
  publicUser,
  cancelRuns,
} from "./db.js";
const auth = Router();
const cookie = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/api",
};
const week = 7 * 86400000;
export function cookieValue(req, key) {
  return (req.headers.cookie || "")
    .split(";")
    .map((v) => v.trim())
    .find((v) => v.startsWith(key + "="))
    ?.slice(key.length + 1);
}
function issue(res, u, family = token()) {
  const rt = token();
  run(
    "INSERT INTO sessions VALUES(?,?,?,?,0)",
    hash(rt),
    u.id,
    family,
    Date.now() + week,
  );
  res.cookie("refresh", rt, { ...cookie, maxAge: week });
  res.cookie(
    "access",
    jwt.sign({ id: u.id, family, v: u.version }, secret, {
      algorithm: "HS256",
      expiresIn: "15m",
    }),
    { ...cookie, maxAge: 900000 },
  );
}
export function protect(req, res, next) {
  try {
    const p = jwt.verify(cookieValue(req, "access"), secret, {
      algorithms: ["HS256"],
    });
    const u = one("SELECT * FROM users WHERE id=?", p.id);
    if (
      !u ||
      u.disabled ||
      u.version !== p.v ||
      !one(
        "SELECT 1 FROM sessions WHERE family=? AND used=0 AND expires>?",
        p.family,
        Date.now(),
      )
    )
      return res.status(401).json({ error: "Sign in again." });
    req.user = u;
    req.family = p.family;
    next();
  } catch {
    return res.status(401).json({ error: "Sign in again." });
  }
}
const emailOf = (s) => (typeof s === "string" ? s.trim().toLowerCase() : "");
function password(s) {
  if (typeof s !== "string" || s.length < 10 || Buffer.byteLength(s) > 72)
    fail(400, "Use a password of at least 10 characters and at most 72 bytes.");
  return s;
}
auth.use(
  ["/auth/login", "/auth/signup", "/auth/forgot", "/auth/reset"],
  rateLimit({
    windowMs: 900000,
    limit: 60,
    message: { error: "Too many requests. Try again later." },
  }),
);
auth.post("/auth/signup", async (req, res) => {
  const email = emailOf(req.body.email),
    name = String(req.body.name || "").trim();
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    email.length > 254 ||
    !name ||
    name.length > 100
  )
    fail(400, "Enter your name and a valid email address.");
  const digest = await bcrypt.hash(password(req.body.password), 12);
  if (one("SELECT id FROM users WHERE email=?", email))
    fail(409, "Email already registered.");
  const id = Number(
    run(
      "INSERT INTO users(email,name,password) VALUES(?,?,?)",
      email,
      name,
      digest,
    ).lastInsertRowid,
  );
  issue(res, one("SELECT * FROM users WHERE id=?", id));
  res.status(201).json(publicUser(id));
});
auth.post("/auth/login", async (req, res) => {
  const u = one("SELECT * FROM users WHERE email=?", emailOf(req.body.email));
  if (
    !u ||
    u.disabled ||
    typeof req.body.password !== "string" ||
    !(await bcrypt.compare(req.body.password, u.password))
  )
    fail(401, "Email or password is incorrect.");
  issue(res, u);
  res.json(publicUser(u.id));
});
auth.post("/auth/refresh", (req, res) => {
  const key = hash(cookieValue(req, "refresh") || "");
  const ok = tx(() => {
    const s = one("SELECT * FROM sessions WHERE hash=?", key);
    if (!s) return false;
    const u = one("SELECT * FROM users WHERE id=?", s.user);
    if (s.used || s.expires <= Date.now() || u.disabled) {
      run("DELETE FROM sessions WHERE family=?", s.family);
      return false;
    }
    run("UPDATE sessions SET used=1 WHERE hash=?", key);
    issue(res, u, s.family);
    return true;
  });
  if (!ok) fail(401, "Your session expired.");
  res.json({ ok: true });
});
auth.post("/auth/logout", (req, res) => {
  run(
    "DELETE FROM sessions WHERE family=(SELECT family FROM sessions WHERE hash=?)",
    hash(cookieValue(req, "refresh") || ""),
  );
  for (const k of ["access", "refresh"]) res.clearCookie(k, cookie);
  res.sendStatus(204);
});
auth.post("/auth/forgot", (req, res) => {
  const u = one(
    "SELECT id FROM users WHERE email=? AND disabled=0",
    emailOf(req.body.email),
  );
  if (u) {
    const t = token();
    run(
      "UPDATE users SET reset=?,expires=? WHERE id=?",
      hash(t),
      Date.now() + 1800000,
      u.id,
    );
    if (process.env.NODE_ENV !== "production")
      console.info(
        "Development mailbox:",
        (process.env.APP_ORIGIN || "http://localhost:3000") + "/#reset/" + t,
      );
    else if (process.env.RESET_MAILBOX)
      appendFileSync(
        process.env.RESET_MAILBOX,
        JSON.stringify({
          email: emailOf(req.body.email),
          link: process.env.APP_ORIGIN + "/#reset/" + t,
        }) + "\n",
        { mode: 0o600 },
      );
  }
  res.json({
    message: "If your account exists, a reset link has been issued.",
  });
});
auth.post("/auth/reset", async (req, res) => {
  const digest = await bcrypt.hash(password(req.body.password), 12);
  tx(() => {
    const u = one(
      "SELECT id FROM users WHERE reset=? AND expires>? AND disabled=0",
      hash(String(req.body.token || "")),
      Date.now(),
    );
    if (!u) fail(400, "Reset link expired or already used.");
    run(
      "UPDATE users SET password=?,reset=NULL,expires=NULL,version=version+1 WHERE id=?",
      digest,
      u.id,
    );
    run("DELETE FROM sessions WHERE user=?", u.id);
  });
  res.sendStatus(204);
});
auth.get("/me", protect, (req, res) => res.json(publicUser(req.user.id)));
auth.use("/admin", protect, (req, res, next) =>
  req.user.role === "admin"
    ? next()
    : res.status(403).json({ error: "Administrator access required." }),
);
auth.get("/admin/users", (req, res) =>
  res.json(
    all("SELECT id,email,name,role,disabled,plan FROM users ORDER BY id"),
  ),
);
auth.patch("/admin/users/:id", (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id || typeof req.body.disabled !== "boolean")
    fail(400, "Invalid account update.");
  if (!publicUser(id)) fail(404, "Account not found.");
  tx(() => {
    run(
      "UPDATE users SET disabled=?,version=version+1 WHERE id=?",
      Number(req.body.disabled),
      id,
    );
    run("DELETE FROM sessions WHERE user=?", id);
    if (req.body.disabled)
      all("SELECT id FROM sites WHERE user=?", id).forEach((s) =>
        cancelRuns(s.id),
      );
  });
  res.json(publicUser(id));
});
export default auth;
