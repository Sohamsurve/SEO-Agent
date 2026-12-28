import { pathToFileURL } from "node:url";
import { one, all, run, tx, token, plans } from "./db.js";
import { audit } from "./crawl.js";
import { recommend } from "./ai.js";
export function schedule(now = Date.now()) {
  tx(() => {
    const due = all(
      "SELECT s.*,u.plan FROM sites s JOIN users u ON u.id=s.user WHERE s.active=1 AND u.disabled=0 AND s.due<=? ORDER BY s.due LIMIT 100",
      now,
    );
    for (const s of due) {
      const minutes = Math.max(s.minutes, plans[s.plan].min);
      if (
        !one(
          "SELECT id FROM runs WHERE site=? AND status IN ('queued','running','retry')",
          s.id,
        )
      )
        run(
          "INSERT OR IGNORE INTO runs(site,revision,slot,status,ready) VALUES(?,?,?,'queued',?)",
          s.id,
          s.revision,
          s.due,
          now,
        );
      run(
        "UPDATE sites SET due=?,minutes=? WHERE id=?",
        now + minutes * 60000,
        minutes,
        s.id,
      );
    }
  });
}
const join =
  " FROM runs r JOIN sites s ON s.id=r.site JOIN users u ON u.id=s.user ";
export function claim(ai = false, now = Date.now()) {
  const status = ai ? "ai_status" : "status",
    ready = ai ? "ai_ready" : "ready",
    lease = ai ? "ai_lease" : "lease",
    tries = ai ? "ai_tries" : "tries";
  return tx(() => {
    const job = one(
      "SELECT r.*,s.url,u.plan" +
        join +
        "WHERE s.active=1 AND u.disabled=0 AND s.revision=r.revision AND " +
        (ai ? "u.plan<>'Free' AND r.status='complete' AND " : "") +
        "r." +
        status +
        " IN ('queued','running','retry') AND r." +
        ready +
        "<=? ORDER BY (u.plan='Business') DESC,r." +
        ready +
        ",r.id LIMIT 1",
      now,
    );
    if (!job) return;
    const key = token();
    run(
      "UPDATE runs SET " +
        status +
        "='running'," +
        lease +
        "=?," +
        tries +
        "=" +
        tries +
        "+1," +
        ready +
        "=?" +
        (ai ? "" : ",started=COALESCE(started,?)") +
        " WHERE id=?",
      key,
      now + 600000,
      ...(ai ? [] : [now]),
      job.id,
    );
    return { ...job, key, attempt: job[tries] + 1 };
  });
}
export async function work(ai = false) {
  const j = claim(ai);
  if (!j) return false;
  const lease = ai ? "ai_lease" : "lease",
    ready = ai ? "ai_ready" : "ready";
  const heartbeat = setInterval(
    () =>
      run(
        "UPDATE runs SET " + ready + "=? WHERE id=? AND " + lease + "=?",
        Date.now() + 600000,
        j.id,
        j.key,
      ),
    30000,
  );
  try {
    if (ai) {
      const insight = await recommend(JSON.parse(j.report));
      run(
        "UPDATE runs SET ai=?,ai_status='complete',ai_lease=NULL WHERE id=? AND ai_lease=? AND site IN (SELECT s.id FROM sites s JOIN users u ON u.id=s.user WHERE s.active=1 AND u.disabled=0 AND u.plan<>'Free')",
        JSON.stringify(insight),
        j.id,
        j.key,
      );
    } else {
      const report = await audit(j.url);
      run(
        "UPDATE runs SET status='complete',report=?,error=NULL,finished=?,lease=NULL,ai_status=CASE WHEN (SELECT plan FROM users JOIN sites ON users.id=sites.user WHERE sites.id=runs.site)='Free' THEN 'ineligible' ELSE 'queued' END WHERE id=? AND lease=?",
        JSON.stringify(report),
        Date.now(),
        j.id,
        j.key,
      );
    }
  } catch (e) {
    const state = j.attempt >= 3 ? "failed" : "retry",
      next = Date.now() + Math.pow(2, j.attempt - 1) * 30000;
    if (ai) {
      run(
        "UPDATE runs SET ai_status=?,ai_ready=?,ai_lease=NULL WHERE id=? AND ai_lease=?",
        state,
        next,
        j.id,
        j.key,
      );
      console.error("Recommendation attempt failed:", e.message.slice(0, 180));
    } else
      run(
        "UPDATE runs SET status=?,ready=?,error=?,lease=NULL,finished=? WHERE id=? AND lease=?",
        state,
        next,
        String(e.message).slice(0, 240),
        state === "failed" ? Date.now() : null,
        j.id,
        j.key,
      );
  } finally {
    clearInterval(heartbeat);
  }
  return true;
}
async function loop(ai) {
  for (;;) {
    try {
      if (!ai) schedule();
      if (await work(ai)) continue;
    } catch (e) {
      console.error("Worker error:", e.message);
    }
    await new Promise((ok) => setTimeout(ok, 2000));
  }
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log("FlowPilot worker online");
  await Promise.all([loop(false), loop(true)]);
}
