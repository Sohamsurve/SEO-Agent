import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import os from "node:os";

const dir = mkdtempSync(path.join(os.tmpdir(), "flowpilot-rzp-"));
Object.assign(process.env, {
  DATA_DIR: dir,
  BILLING_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_fixture",
  RAZORPAY_KEY_SECRET: "fixtureKey",
  RAZORPAY_WEBHOOK_SECRET: "fixtureWebhook",
  RAZORPAY_PRO_PLAN_ID: "plan_pro",
  RAZORPAY_BUSINESS_PLAN_ID: "plan_business",
});
const realFetch = globalThis.fetch,
  calls = [];
let remote, server, base, cookie, source;
globalThis.fetch = async (url, options) => {
  const endpoint = new URL(url);
  if (endpoint.hostname !== "api.razorpay.com") return realFetch(url, options);
  assert.equal(
    options.headers.Authorization,
    "Basic " + Buffer.from("rzp_test_fixture:fixtureKey").toString("base64"),
  );
  const body = options.body ? JSON.parse(options.body) : null;
  calls.push([options.method, endpoint.pathname, body]);
  if (options.method === "POST" && endpoint.pathname === "/v1/subscriptions") {
    remote = {
      id: "sub_abc",
      plan_id: body.plan_id,
      status: "created",
      short_url: "https://rzp.io/r/test",
      notes: body.notes,
    };
  } else if (options.method === "PATCH") {
    remote.plan_id = body.plan_id;
  } else if (endpoint.pathname.endsWith("/cancel")) {
    remote.status = "cancelled";
  }
  return Response.json(remote);
};
const { app } = await import("../server/app.js");
const { one, db } = await import("../server/db.js");
const { razorpayConfig } = await import("../server/razorpay.js");
before(async () => {
  server = await new Promise((resolve, reject) => {
    const s = app.listen(0, "127.0.0.1", (err) =>
      err ? reject(err) : resolve(s),
    );
  });
  base = "http://127.0.0.1:" + server.address().port + "/api";
  const r = await realFetch(base + "/auth/signup", {
    method: "POST",
    headers: { "x-flowpilot": "1", "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Test buyer",
      email: "buyer@example.test",
      password: "assessmentTest123",
    }),
  });
  assert.equal(r.status, 201);
  cookie = r.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
});
after(async () => {
  globalThis.fetch = realFetch;
  if (server) await new Promise((ok) => server.close(ok));
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
const checkout = (plan) =>
  realFetch(base + "/billing/checkout", {
    method: "POST",
    headers: { "x-flowpilot": "1", "Content-Type": "application/json", cookie },
    body: JSON.stringify({ plan }),
  });
const state = async () =>
  (await realFetch(base + "/billing", { headers: { cookie } })).json();
function event(name) {
  return JSON.stringify({
    event: "subscription." + name,
    payload: { subscription: { entity: { ...remote } } },
  });
}
function deliver(
  raw,
  sig = createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET)
    .update(raw)
    .digest("hex"),
) {
  return realFetch(base + "/razorpay/webhook", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Razorpay-Signature": sig,
    },
    body: raw,
  });
}
test("Razorpay rejects live keys and ambiguous price mapping", () => {
  assert.throws(() =>
    razorpayConfig({ ...process.env, RAZORPAY_KEY_ID: "rzp_live_dummy" }),
  );
  assert.throws(() =>
    razorpayConfig({ ...process.env, RAZORPAY_PRO_PLAN_ID: "plan_business" }),
  );
});
test("Razorpay HTTP checkout and callbacks synchronize the subscription lifecycle", async () => {
  const r = await checkout("Pro");
  assert.equal(r.status, 200);
  assert.equal((await r.json()).url, remote.short_url);
  assert.equal((await state()).plan, "Free");
  await checkout("Pro");
  assert.equal(calls.filter((c) => c[0] === "POST").length, 1);
  assert.equal(calls[0][2].plan_id, "plan_pro");
  remote.status = "active";
  source = event("activated");
  assert.equal((await deliver(source, "forged")).status, 400);
  assert.equal((await state()).plan, "Free");
  assert.equal((await deliver(source)).status, 200);
  assert.equal((await state()).plan, "Pro");
  await deliver(source);
  assert.equal((await state()).history.length, 1);
  assert.equal((await checkout("Business")).status, 200);
  assert.equal(calls.at(-1)[0], "PATCH");
  assert.equal((await state()).plan, "Pro");
  await deliver(event("updated"));
  assert.equal((await state()).plan, "Business");
  remote.status = "pending";
  await deliver(event("pending"));
  assert.equal((await state()).plan, "Free");
  remote.status = "active";
  await deliver(event("resumed"));
  assert.equal((await state()).plan, "Business");
  const delayed = JSON.stringify({
    event: "subscription.charged",
    payload: { subscription: { entity: { ...remote, plan_id: "plan_pro" } } },
  });
  await deliver(delayed);
  assert.equal((await state()).plan, "Business");
  await checkout("Free");
  assert.equal(calls.at(-1)[1], "/v1/subscriptions/sub_abc/cancel");
  await deliver(event("cancelled"));
  assert.equal((await state()).plan, "Free");
  assert.equal((await state()).hasSubscription, false);
  await deliver(source);
  assert.equal((await state()).plan, "Free");
  assert.equal(one("SELECT count(*) n FROM orders").n, 0);
});
