import { createRazorpay, razorpayConfig } from "./razorpay.js";
import Stripe from "stripe";
import { Router } from "express";
import { createHmac, timingSafeEqual } from "node:crypto";
import {
  one,
  all,
  run,
  tx,
  fail,
  token,
  secret,
  syncPlan,
  plans,
} from "./db.js";
export const provider = process.env.BILLING_PROVIDER || "mock";
if (!["stripe", "razorpay", "mock"].includes(provider))
  throw Error("Unknown BILLING_PROVIDER");
export const razorpay =
  provider === "razorpay" ? createRazorpay(razorpayConfig(process.env)) : null;
const prices = {
  Pro: process.env.STRIPE_PRO_PRICE_ID,
  Business: process.env.STRIPE_BUSINESS_PRICE_ID,
};
if (
  provider === "stripe" &&
  (!process.env.STRIPE_SECRET_KEY?.startsWith("sk_test_") ||
    !process.env.STRIPE_WEBHOOK_SECRET ||
    !prices.Pro ||
    !prices.Business)
)
  throw Error("Stripe test key, webhook secret and both price IDs required.");
const stripe =
  provider === "stripe" ? new Stripe(process.env.STRIPE_SECRET_KEY) : null;
const origin = process.env.APP_ORIGIN || "http://localhost:3000";
const sign = (data) =>
  createHmac("sha256", secret)
    .update("mock-billing:" + data)
    .digest("hex");
export function mockCallback(raw, sig) {
  const mac = Buffer.from(sign(raw));
  const supplied = Buffer.from(String(sig));
  if (mac.length !== supplied.length || !timingSafeEqual(mac, supplied))
    fail(400, "Invalid billing signature.");
  const { id, outcome } = JSON.parse(raw);
  tx(() => {
    const order = one("SELECT * FROM orders WHERE id=?", id);
    if (!order) fail(404, "Checkout not found.");
    if (order.done) return;
    const newer = one(
      "SELECT 1 FROM orders WHERE user=? AND rowid>(SELECT rowid FROM orders WHERE id=?) AND done=1",
      order.user,
      id,
    );
    run("UPDATE orders SET done=1 WHERE id=?", id);
    if (newer) return;
    syncPlan(
      order.user,
      order.plan,
      outcome === "failed"
        ? "payment_failed"
        : order.plan === "Free"
          ? "cancelled"
          : "active",
      id,
    );
  });
}
export function createWebhook(client, signingSecret) {
  return async function webhook(req, res) {
    if (!client) fail(404, "Stripe is not configured.");
    let event;
    try {
      event = client.webhooks.constructEvent(
        req.body,
        req.headers["stripe-signature"],
        signingSecret,
      );
    } catch {
      fail(400, "Invalid webhook signature.");
    }
    if (
      !/^(checkout\.session\.completed|customer\.subscription\.(created|updated|deleted)|invoice\.(paid|payment_failed))$/.test(
        event.type,
      ) ||
      one("SELECT id FROM events WHERE id=?", event.id)
    )
      return res.sendStatus(200);
    const customer = event.data.object.customer,
      u = one("SELECT id FROM users WHERE customer=?", customer);
    if (!u) return res.sendStatus(200);
    // A concurrent callback may have committed while the provider request was outstanding.
    const revision = one("SELECT count(*) n FROM events WHERE user=?", u.id).n;
    const subs = await client.subscriptions.list({
      customer,
      status: "all",
      limit: 100,
    });
    const sub =
      subs.data.find((s) => ["active", "trialing"].includes(s.status)) ||
      subs.data[0];
    const plan =
      Object.keys(prices).find((k) =>
        sub?.items.data.some((i) => i.price.id === prices[k]),
      ) || "Free";
    tx(() => {
      if (
        one("SELECT count(*) n FROM events WHERE user=?", u.id).n !== revision
      )
        fail(503, "Retry billing synchronization.");
      syncPlan(
        u.id,
        plan,
        ["active", "trialing"].includes(sub?.status)
          ? "active"
          : sub?.status || "cancelled",
        event.id,
        event.created * 1000,
      );
    });
    res.sendStatus(200);
  };
}
export const webhook = createWebhook(stripe, process.env.STRIPE_WEBHOOK_SECRET);
export const billing = Router();
billing.get("/", (req, res) =>
  res.json({
    provider,
    plan: req.user.plan,
    state: req.user.billing,
    hasSubscription: razorpay?.hasSubscription(req.user.id),
    history: all(
      "SELECT plan,state,created FROM events WHERE user=? ORDER BY rowid DESC LIMIT 40",
      req.user.id,
    ),
  }),
);
billing.post("/checkout", async (req, res) => {
  const { plan } = req.body;
  if (!Object.hasOwn(plans, plan)) fail(400, "Unknown plan.");
  if (razorpay) return res.json(await razorpay.checkout(req.user.id, plan));
  if (!stripe) {
    const id = token();
    run(
      "INSERT INTO orders(id,user,plan,created) VALUES(?,?,?,?)",
      id,
      req.user.id,
      plan,
      Date.now(),
    );
    return res.json({ url: "#checkout/" + id });
  }
  let customer = req.user.customer;
  if (!customer) {
    const c = await stripe.customers.create(
      { email: req.user.email, metadata: { user: String(req.user.id) } },
      { idempotencyKey: "flowpilot-user-" + req.user.id },
    );
    customer = c.id;
    run("UPDATE users SET customer=? WHERE id=?", customer, req.user.id);
  }
  if (
    req.user.plan !== "Free" ||
    plan === "Free" ||
    (
      await stripe.subscriptions.list({ customer, status: "all", limit: 10 })
    ).data.some(
      (sub) => !["canceled", "incomplete_expired"].includes(sub.status),
    )
  ) {
    const session = await stripe.billingPortal.sessions.create({
      customer,
      return_url: origin + "/#billing",
    });
    return res.json({ url: session.url });
  }
  const session = await stripe.checkout.sessions.create(
    {
      customer,
      mode: "subscription",
      line_items: [{ price: prices[plan], quantity: 1 }],
      success_url: origin + "/#billing/success",
      cancel_url: origin + "/#billing/cancel",
    },
    {
      idempotencyKey:
        "checkout-" +
        req.user.id +
        "-" +
        plan +
        "-" +
        Math.floor(Date.now() / 1800000),
    },
  );
  res.json({ url: session.url });
});
billing.get("/checkout/:id", (req, res) => {
  const o = one(
    "SELECT plan,done FROM orders WHERE id=? AND user=?",
    req.params.id,
    req.user.id,
  );
  if (!o || provider !== "mock") fail(404, "Checkout not found.");
  res.json(o);
});
billing.post("/checkout/:id", (req, res) => {
  const o = one(
    "SELECT * FROM orders WHERE id=? AND user=?",
    req.params.id,
    req.user.id,
  );
  if (!o || provider !== "mock") fail(404, "Checkout not found.");
  if (!["paid", "failed"].includes(req.body.outcome))
    fail(400, "Choose a checkout outcome.");
  if (Date.now() - o.created > 1800000) fail(410, "Checkout expired.");
  const raw = JSON.stringify({ id: o.id, outcome: req.body.outcome });
  mockCallback(raw, sign(raw));
  res.json({ ok: true });
});
