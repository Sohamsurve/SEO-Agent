import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import {
  all,
  one,
  run,
  tx,
  plans,
  publicUser,
  siteFor,
  fail,
  cancelRuns,
} from "./db.js";
import { validateSite, normalize } from "./crawl.js";
export const sites = Router();
sites.use(
  rateLimit({
    windowMs: 60000,
    limit: 180,
    message: { error: "Request limit reached. Try again in a minute." },
  }),
);
sites.get("/", (req, res) =>
  res.json(
    all(
      `SELECT sites.*,(SELECT status FROM runs WHERE site=sites.id ORDER BY id DESC LIMIT 1) status,(SELECT json_extract(report,'$.overall') FROM runs WHERE site=sites.id AND report IS NOT NULL ORDER BY id DESC LIMIT 1) score FROM sites WHERE user=? ORDER BY id DESC`,
      req.user.id,
    ),
  ),
);
export function saveSite(user, input, old) {
  const account = publicUser(user);
  if (!account || account.disabled) fail(403, "Account unavailable.");
  const plan = plans[account.plan];
  const name = input.name,
    minutes = input.minutes,
    active = input.active;
  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.trim().length > 100 ||
    !Number.isInteger(minutes) ||
    minutes < plan.min ||
    minutes > 43200 ||
    typeof active !== "boolean"
  )
    fail(400, "Check the name and the minimum schedule for your plan.");
  if (
    active &&
    one(
      "SELECT count(*) n FROM sites WHERE user=? AND active=1 AND id<>?",
      user,
      old?.id || 0,
    ).n >= plan.limit
  )
    fail(409, "Your plan has reached its active website limit.");
  if (
    one(
      "SELECT id FROM sites WHERE user=? AND url=? AND id<>?",
      user,
      input.url,
      old?.id || 0,
    )
  )
    fail(409, "This website already exists.");
  if (old) {
    const changed =
      old.url !== input.url ||
      old.minutes !== minutes ||
      Boolean(old.active) !== active;
    if (changed) cancelRuns(old.id);
    const last = one(
      "SELECT max(slot) slot FROM runs WHERE site=?",
      old.id,
    ).slot;
    const due = changed
      ? Math.max(Date.now(), last === null ? 0 : last + minutes * 60000)
      : old.due;
    run(
      "UPDATE sites SET name=?,url=?,minutes=?,active=?,revision=revision+?,due=? WHERE id=?",
      name.trim(),
      input.url,
      minutes,
      Number(active),
      Number(changed),
      due,
      old.id,
    );
    return old.id;
  }
  return Number(
    run(
      "INSERT INTO sites(user,name,url,minutes,active,due) VALUES(?,?,?,?,?,?)",
      user,
      name.trim(),
      input.url,
      minutes,
      Number(active),
      Date.now(),
    ).lastInsertRowid,
  );
}
sites.post("/", async (req, res) => {
  const url = await validateSite(normalize(req.body.url));
  const id = tx(() =>
    saveSite(req.user.id, { ...req.body, url, active: true }),
  );
  res.status(201).json(siteFor(id, req.user.id));
});
sites.patch("/:id", async (req, res) => {
  const old = siteFor(req.params.id, req.user.id);
  const url =
    req.body.url !== undefined && req.body.url !== old.url
      ? await validateSite(normalize(req.body.url))
      : old.url;
  tx(() => {
    const s = siteFor(old.id, req.user.id);
    if (s.revision !== old.revision)
      fail(409, "Monitoring changed. Reload and try again.");
    saveSite(
      req.user.id,
      {
        name: req.body.name ?? s.name,
        minutes: req.body.minutes ?? s.minutes,
        active: req.body.active ?? Boolean(s.active),
        url,
      },
      s,
    );
  });
  res.json(siteFor(old.id, req.user.id));
});
sites.delete("/:id", (req, res) => {
  siteFor(req.params.id, req.user.id);
  run("DELETE FROM sites WHERE id=?", req.params.id);
  res.sendStatus(204);
});
sites.get("/:id", (req, res) => {
  const site = siteFor(req.params.id, req.user.id);
  const cursor = req.query.before;
  if (
    cursor !== undefined &&
    (typeof cursor !== "string" ||
      !/^[1-9]\d*$/.test(cursor) ||
      !Number.isSafeInteger(Number(cursor)))
  )
    fail(400, "Invalid history cursor.");
  const rows = all(
    "SELECT id,status,tries,slot,started,finished,error,ai_status,json_extract(report,'$.overall') score FROM runs WHERE site=? AND id<? ORDER BY id DESC LIMIT 201",
    site.id,
    cursor === undefined ? Number.MAX_SAFE_INTEGER : Number(cursor),
  );
  const runs = rows.slice(0, 200);
  res.json({
    site,
    runs,
    nextBefore: rows.length > 200 ? runs.at(-1).id : null,
  });
});
sites.get("/:id/runs/:run", (req, res) => {
  siteFor(req.params.id, req.user.id);
  const r = one(
    "SELECT id,report,ai,ai_status,status,error,slot FROM runs WHERE site=? AND id=?",
    req.params.id,
    req.params.run,
  );
  if (!r) fail(404, "Audit not found.");
  res.json({
    ...r,
    report: JSON.parse(r.report),
    ai: req.user.plan === "Free" ? null : JSON.parse(r.ai),
  });
});
