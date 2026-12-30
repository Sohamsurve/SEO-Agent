import { createHmac, timingSafeEqual } from "node:crypto";
import { one, run, tx, fail, syncPlan, token, hash } from "./db.js";

export function razorpayConfig(env) {
  const key = env.RAZORPAY_KEY_ID,
    secret = env.RAZORPAY_KEY_SECRET,
    webhookSecret = env.RAZORPAY_WEBHOOK_SECRET;
  const prices = {
    Pro: env.RAZORPAY_PRO_PLAN_ID,
    Business: env.RAZORPAY_BUSINESS_PLAN_ID,
  };
  if (
    !/^rzp_test_[a-zA-Z0-9]+$/.test(key || "") ||
    !secret ||
    !webhookSecret ||
    !Object.values(prices).every((v) => /^plan_[a-zA-Z0-9]+$/.test(v || "")) ||
    prices.Pro === prices.Business
  )
    throw Error(
      "Razorpay requires test-mode keys, a webhook secret, and two distinct plan IDs.",
    );
  return { key, secret, webhookSecret, prices };
}
export function createRazorpay(config, transport = fetch) {
  const { key, secret, webhookSecret, prices } = config;
  const current = (user) =>
    one("SELECT * FROM razorpay_subscriptions WHERE user=?", user);
  const terminal = (status) =>
    ["cancelled", "completed", "expired"].includes(status);
  async function request(method, path, body) {
    const response = await transport(
      "https://api.razorpay.com/v1/subscriptions" + path,
      {
        method,
        headers: {
          Authorization:
            "Basic " + Buffer.from(key + ":" + secret).toString("base64"),
          "Content-Type": "application/json",
        },
        redirect: "error",
        signal: AbortSignal.timeout(12000),
        body: body === undefined ? undefined : JSON.stringify(body),
      },
    );
    if (!response.ok) {
      if (response.status === 400)
        fail(
          409,
          "Razorpay declined this subscription change. Check its current state in the test dashboard.",
        );
      fail(502, "Razorpay is unavailable.");
    }
    return response.json();
  }
  function hosted(sub) {
    let url;
    try {
      url = new URL(sub.short_url);
    } catch {
      fail(502, "Missing Razorpay checkout URL.");
    }
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      !(
        url.hostname === "rzp.io" ||
        url.hostname.endsWith(".rzp.io") ||
        url.hostname === "rzp.co" ||
        url.hostname.endsWith(".rzp.co") ||
        url.hostname === "razorpay.com" ||
        url.hostname.endsWith(".razorpay.com")
      )
    )
      fail(502, "Unexpected Razorpay checkout URL.");
    return { url: url.href };
  }
  async function checkout(user, plan) {
    const row = tx(() => {
      let r = current(user);
      if (r && !r.subscription && Date.now() - r.created < 60000)
        fail(409, "Checkout creation is in progress. Try again shortly.");
      if (r?.subscription || plan === "Free") return r;
      run(
        "INSERT OR REPLACE INTO razorpay_subscriptions(user,reference,created) VALUES(?,?,?)",
        user,
        token(),
        Date.now(),
      );
      return current(user);
    });
    if (!row) fail(409, "There is no Razorpay subscription to cancel.");
    if (!row.subscription) {
      if (plan === "Free") fail(409, "No subscription has been created yet.");
      let sub;
      try {
        sub = await request("POST", "", {
          plan_id: prices[plan],
          total_count: 12,
          quantity: 1,
          customer_notify: 0,
          notes: { flowpilot_reference: row.reference },
        });
      } catch (err) {
        run(
          "DELETE FROM razorpay_subscriptions WHERE reference=? AND subscription IS NULL",
          row.reference,
        );
        throw err;
      }
      if (!/^sub_[a-zA-Z0-9]+$/.test(sub.id))
        fail(502, "Invalid Razorpay subscription.");
      const result = hosted(sub);
      if (
        !run(
          "UPDATE razorpay_subscriptions SET subscription=? WHERE reference=? AND (subscription IS NULL OR subscription=?)",
          sub.id,
          row.reference,
          sub.id,
        ).changes
      )
        fail(409, "Checkout has changed. Reload billing.");
      return result;
    }
    const path = "/" + row.subscription;
    const sub = await request("GET", path);
    if (terminal(sub.status))
      fail(
        409,
        "Subscription has ended. Wait for the billing webhook or retry its delivery in Razorpay.",
      );
    if (plan === "Free") {
      await request("POST", path + "/cancel", { cancel_at_cycle_end: 0 });
      return { url: "#billing/success" };
    }
    if (sub.status === "created" && sub.plan_id === prices[plan])
      return hosted(sub);
    if (sub.status !== "active")
      fail(
        409,
        "Finish the pending checkout or cancel it before choosing a different plan.",
      );
    if (sub.plan_id !== prices[plan])
      await request("PATCH", path, {
        plan_id: prices[plan],
        schedule_change_at: "now",
      });
    return { url: "#billing/success" };
  }
  async function webhook(req, res) {
    const signature = req.get("x-razorpay-signature");
    if (
      !Buffer.isBuffer(req.body) ||
      !/^[a-f0-9]{64}$/i.test(signature) ||
      !timingSafeEqual(
        createHmac("sha256", webhookSecret).update(req.body).digest(),
        Buffer.from(signature, "hex"),
      )
    )
      fail(400, "Invalid Razorpay signature.");
    let event;
    try {
      event = JSON.parse(req.body);
    } catch {
      fail(400, "Invalid Razorpay event.");
    }
    const entity = event?.payload?.subscription?.entity;
    if (
      !event?.event?.startsWith("subscription.") ||
      !/^sub_[a-zA-Z0-9]+$/.test(entity?.id || "")
    )
      return res.sendStatus(200);
    const eventId = "razorpay:" + hash(req.body);
    if (one("SELECT id FROM events WHERE id=?", eventId))
      return res.sendStatus(200);
    const row = one(
      "SELECT * FROM razorpay_subscriptions WHERE subscription=? OR (subscription IS NULL AND reference=?)",
      entity.id,
      entity.notes?.flowpilot_reference || "",
    );
    if (!row) return res.sendStatus(200);
    const sub = await request("GET", "/" + entity.id);
    const plan = Object.keys(prices).find((k) => prices[k] === sub.plan_id);
    if (sub.id !== entity.id || !plan)
      fail(503, "Unknown subscription or plan.");
    tx(() => {
      if (one("SELECT id FROM events WHERE id=?", eventId)) return;
      const latest = current(row.user);
      if (latest?.reference !== row.reference) return;
      if (latest.revision !== row.revision)
        fail(503, "Retry billing synchronization.");
      run(
        "UPDATE razorpay_subscriptions SET subscription=?,revision=revision+1 WHERE user=?",
        sub.id,
        row.user,
      );
      syncPlan(row.user, plan, sub.status, eventId);
      if (terminal(sub.status))
        run("DELETE FROM razorpay_subscriptions WHERE user=?", row.user);
    });
    return res.sendStatus(200);
  }
  return {
    checkout,
    webhook,
    hasSubscription: (user) => Boolean(current(user)?.subscription),
  };
}
