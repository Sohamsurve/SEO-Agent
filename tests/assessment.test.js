import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import Stripe from "stripe";
import bcrypt from "bcryptjs";
const tmp = mkdtempSync(path.join(os.tmpdir(), "flowpilot-test-"));
process.env.DATA_DIR = tmp;
process.env.BILLING_PROVIDER = "mock";
process.env.STRIPE_PRO_PRICE_ID = "price_test_pro";
const { app } = await import("../server/app.js");
const { db, one, all, run, tx, hash, token, syncPlan } =
  await import("../server/db.js");
const { audit, normalize, publicAddress, inspect, score, fetchPage } =
  await import("../server/crawl.js");
const { saveSite } = await import("../server/sites.js");
const { mockCallback, createWebhook } = await import("../server/billing.js");
const { claim, schedule, work } = await import("../server/worker.js");
let server, base;
before(async () => {
  server = await new Promise((ok, no) => {
    const s = app.listen(0, "127.0.0.1", (e) => (e ? no(e) : ok(s)));
  });
  base = "http://127.0.0.1:" + server.address().port + "/api";
});
after(async () => {
  if (server) await new Promise((ok) => server.close(ok));
  db.close();
  rmSync(tmp, { recursive: true, force: true });
});
const pass = "Integration-password-123";
function client() {
  let cookies = {};
  return async (endpoint, method = "GET", body, headers = {}) => {
    const r = await fetch(base + endpoint, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-FlowPilot": "1",
        Cookie: Object.entries(cookies)
          .map(([k, v]) => k + "=" + v)
          .join("; "),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    for (const c of r.headers.getSetCookie()) {
      const [name, value] = c.split(";")[0].split("=");
      cookies[name] = value;
    }
    return {
      code: r.status,
      data: r.status === 204 ? null : await r.json(),
      cookies: { ...cookies },
    };
  };
}
async function signup(request) {
  const email = token().slice(0, 10) + "@example.test";
  const r = await request("/auth/signup", "POST", {
    name: "Test",
    email,
    password: pass,
    role: "admin",
    plan: "Business",
  });
  assert.equal(r.code, 201);
  return { ...r, email };
}
function owner(plan = "Free") {
  return Number(
    run(
      "INSERT INTO users(name,email,password,plan) VALUES('Test',?,'unusable',?)",
      token(),
      plan,
    ).lastInsertRowid,
  );
}
function site(user, n = 1, minutes = 1440) {
  return saveSite(user, {
    name: "Site " + n,
    url: "https://example.com/" + n,
    minutes,
    active: true,
  });
}
const f = (url, html, status = 200, type = "text/html") => ({
  url,
  status,
  body: html,
  bytes: Buffer.byteLength(html),
  ms: 100,
  headers: { "content-type": type },
  redirects: 0,
});
test("Signup normalizes identity, hashes passwords and ignores role or plan injection", async () => {
  const c = client(),
    u = await signup(c);
  assert.equal(u.data.role, "user");
  assert.equal(u.data.plan, "Free");
  assert.ok(
    await bcrypt.compare(
      pass,
      one("SELECT password FROM users WHERE id=?", u.data.id).password,
    ),
  );
  assert.equal(
    (
      await c("/auth/signup", "POST", {
        email: u.email.toUpperCase(),
        name: "Dupe",
        password: pass,
      })
    ).code,
    409,
  );
  assert.equal(
    (await c("/auth/login", "POST", { email: u.email, password: "wrong" }))
      .code,
    401,
  );
  assert.equal((await c("/admin/users")).code, 403);
});
test("Refresh rotates secrets, detects reuse and revokes the family", async () => {
  const c = client(),
    u = await signup(c);
  const r = await c("/auth/refresh", "POST");
  assert.equal(r.code, 200);
  assert.notEqual(r.cookies.refresh, u.cookies.refresh);
  assert.equal((await c("/me")).code, 200);
  assert.equal(
    (
      await c("/auth/refresh", "POST", null, {
        Cookie: "refresh=" + u.cookies.refresh,
      })
    ).code,
    401,
  );
  assert.equal((await c("/me")).code, 401);
});
test("Logout invalidates access and refresh cookies", async () => {
  const c = client(),
    u = await signup(c);
  await c("/auth/logout", "POST");
  assert.equal(
    (await c("/me", "GET", null, { Cookie: "access=" + u.cookies.access }))
      .code,
    401,
  );
  assert.equal(
    (
      await c("/auth/refresh", "POST", null, {
        Cookie: "refresh=" + u.cookies.refresh,
      })
    ).code,
    401,
  );
});
test("Expired reset links are rejected and successful reset consumes token and revokes sessions", async () => {
  const c = client(),
    u = await signup(c),
    t = token();
  run("UPDATE users SET reset=?,expires=? WHERE id=?", hash(t), 1, u.data.id);
  const reset = () =>
    c("/auth/reset", "POST", { token: t, password: pass + "2" });
  assert.equal((await reset()).code, 400);
  run("UPDATE users SET expires=? WHERE id=?", Date.now() + 60000, u.data.id);
  assert.equal((await reset()).code, 204);
  assert.equal((await reset()).code, 400);
  assert.equal((await c("/me")).code, 401);
  assert.equal(
    (await c("/auth/login", "POST", { email: u.email, password: pass + "2" }))
      .code,
    200,
  );
});
test("Admin disables accounts and invalidates their access", async () => {
  const a = client(),
    admin = await signup(a),
    c = client(),
    u = await signup(c);
  run("UPDATE users SET role='admin' WHERE id=?", admin.data.id);
  assert.equal((await a("/admin/users")).code, 200);
  assert.equal(
    (await a("/admin/users/" + u.data.id, "PATCH", { disabled: true })).code,
    200,
  );
  assert.equal((await c("/me")).code, 401);
  assert.equal(
    (await c("/auth/login", "POST", { email: u.email, password: pass })).code,
    401,
  );
  assert.equal((await c("/auth/refresh", "POST")).code, 401);
});
test("CSRF and resource ownership checks apply at the HTTP boundary", async () => {
  const c = client();
  await signup(c);
  const s = site(owner());
  assert.equal((await c("/sites/" + s)).code, 404);
  assert.equal((await c("/sites/" + s, "DELETE")).code, 404);
  assert.equal(
    (await c("/auth/logout", "POST", null, { origin: "https://foreign.test" }))
      .code,
    403,
  );
});
test("Mock billing verifies signatures, handles replay, ignores superseded checkout and applies failure", async () => {
  const c = client(),
    u = await signup(c);
  assert.throws(() => mockCallback("{}", "invalid"), /signature/);
  async function order(plan) {
    return (await c("/billing/checkout", "POST", { plan })).data.url.split(
      "/",
    )[1];
  }
  const old = await order("Business"),
    current = await order("Pro");
  const pay = (id, outcome) =>
    c("/billing/checkout/" + id, "POST", { outcome });
  await pay(current, "paid");
  await pay(current, "paid");
  await pay(old, "paid");
  assert.equal((await c("/me")).data.plan, "Pro");
  assert.equal(
    one("SELECT count(*) n FROM events WHERE user=?", u.data.id).n,
    1,
  );
  await pay(await order("Business"), "failed");
  assert.equal((await c("/me")).data.plan, "Free");
  assert.equal((await c("/me")).data.billing, "payment_failed");
});
test("Free and Pro enforce site and frequency limits", () => {
  const u = owner();
  assert.throws(() => site(u, 1, 60), /minimum/);
  site(u);
  assert.throws(() => site(u, 2), /limit/);
  const p = owner("Pro");
  for (let i = 0; i < 10; i++) site(p, i, 60);
  assert.throws(() => site(p, 10, 60), /limit/);
  assert.throws(() => site(p, 11, 15), /minimum/);
});
test("Business downgrade preserves forty websites, pauses excess and invalidates incompatible work", () => {
  const u = owner("Business");
  for (let i = 0; i < 40; i++) site(u, i, 15);
  schedule();
  tx(() => syncPlan(u, "Free", "active", token()));
  assert.deepEqual(
    [
      ...all("SELECT active,minutes FROM sites WHERE user=? ORDER BY id", u),
    ].map((x) => [x.active, x.minutes]),
    Array.from({ length: 40 }, (_, i) => [Number(i === 0), 1440]),
  );
  assert.equal(
    one(
      "SELECT count(*) n FROM runs r JOIN sites s ON r.site=s.id WHERE s.user=? AND status='cancelled'",
      u,
    ).n,
    40,
  );
});
test("Scheduler coalesces duplicate slots, prioritizes Business, fences expired leases and skips disabled owners", () => {
  run("UPDATE sites SET active=0");
  const a = site(owner("Pro")),
    b = site(owner("Business")),
    d = owner();
  site(d);
  run("UPDATE users SET disabled=1 WHERE id=?", d);
  schedule();
  schedule();
  assert.equal(one("SELECT count(*) n FROM runs WHERE site=?", b).n, 1);
  const j = claim();
  assert.equal(j.site, b);
  assert.equal(claim().site, a);
  assert.equal(claim(), undefined);
  const recovered = claim(false, Date.now() + 601000);
  assert.equal(recovered.id, j.id);
  assert.notEqual(j.key, recovered.key);
  assert.equal(
    run("UPDATE runs SET status='complete' WHERE id=? AND lease=?", j.id, j.key)
      .changes,
    0,
  );
});
test("Worker records bounded retries and final failure for an unreachable destination", async () => {
  run("UPDATE sites SET active=0");
  const u = owner(),
    s = site(u);
  run("UPDATE sites SET url='http://127.0.0.1' WHERE id=?", s);
  schedule();
  for (let i = 0; i < 3; i++) {
    await work();
    const r = one("SELECT * FROM runs WHERE site=?", s);
    assert.equal(r.status, i === 2 ? "failed" : "retry");
    assert.match(r.error, /publicly routable/);
    if (i < 2) assert.ok(r.ready > Date.now());
    run("UPDATE runs SET ready=0 WHERE id=?", r.id);
  }
});
test("URL and IP policy rejects private, reserved, mapped and unsafe destinations", async () => {
  for (const ip of [
    "127.0.0.1",
    "10.1.2.3",
    "169.254.169.254",
    "::1",
    "fe80::1",
    "::ffff:127.0.0.1",
    "100.64.1.2",
    "192.0.2.1",
  ])
    assert.equal(publicAddress(ip), false, ip);
  assert.equal(publicAddress("1.1.1.1"), true);
  assert.equal(publicAddress("2606:4700:4700::1111"), true);
  for (const u of [
    "bad",
    "ftp://example.com",
    "http://a:b@example.com",
    "https://example.com:3000",
  ])
    assert.throws(() => normalize(u));
  await assert.rejects(fetchPage("http://127.0.0.1"), /publicly routable/);
  assert.equal(normalize("https://EXAMPLE.com/#a"), "https://example.com/");
});
test("Crawler respects robots policy, origin, deduplication and six-page ceiling", async () => {
  const base = "https://example.com",
    visited = [];
  const request = async (url) => {
    visited.push(url);
    if (url.endsWith("/robots.txt"))
      return f(url, "User-agent: *\nDisallow: /private", 200, "text/plain");
    if (url.endsWith("sitemap.xml"))
      return f(url, "<urlset/>", 200, "application/xml");
    return f(
      url,
      '<html lang="en"><title>Website</title><h1>Hello</h1>' +
        [
          "/private",
          "/1",
          "/1#part",
          "/2",
          "/3",
          "/4",
          "/5",
          "/6",
          "https://external.test",
        ]
          .map((x) => '<a href="' + x + '">Next</a>')
          .join("") +
        "</html>",
    );
  };
  const r = await audit(base + "/", request);
  assert.equal(r.pages.length, 6);
  assert.equal(new Set(visited).size, visited.length);
  assert.ok(!visited.includes(base + "/private"));
  assert.ok(visited.every((x) => x.startsWith(base)));
  await assert.rejects(audit(base + "/private", request), /disallowed/);
  assert.ok(r.robots && r.sitemap);
});
test("Report reflects measured metadata and reproducible scores", () => {
  const p = inspect(
    f(
      "https://example.com/",
      '<html lang="en"><title>Home</title><meta name="description" content="Description"><h1>Main</h1><h3>Detail</h3><img><img alt=""><script type="application/ld+json">{"@context":"https://schema.org"}</script></html>',
    ),
  );
  assert.equal(p.missingAlt, 1);
  assert.equal(p.emptyAlt, 1);
  assert.equal(p.headingSkips, 1);
  assert.equal(p.schema, true);
  assert.equal(p.description, "Description");
  const a = score([p], true, false, []);
  assert.equal(a.categories.Accessibility, 60);
  assert.deepEqual(a, score([p], true, false, []));
});
test("AI retries independently and preserves the audit through provider errors", async () => {
  const actual = globalThis.fetch,
    original = process.env.AI_PROVIDER;
  process.env.AI_PROVIDER = "openrouter";
  const u = owner("Pro"),
    s = site(u),
    report = JSON.stringify({
      categories: { SEO: 85 },
      issues: [
        {
          title: "Missing description",
          url: "https://example.com/",
          category: "SEO",
        },
      ],
    });
  const id = Number(
    run(
      "INSERT INTO runs(site,revision,slot,status,report,ai_status) VALUES(?,1,1,'complete',?,'queued')",
      s,
      report,
    ).lastInsertRowid,
  );
  try {
    globalThis.fetch = async () => new Response("", { status: 429 });
    await work(true);
    let r = one("SELECT * FROM runs WHERE id=?", id);
    assert.equal(r.ai_status, "retry");
    assert.equal(r.status, "complete");
    assert.equal(r.report, report);
    run("UPDATE runs SET ai_ready=0 WHERE id=?", id);
    globalThis.fetch = async () =>
      Response.json({ choices: [{ message: { content: '{"items":[{}]}' } }] });
    await work(true);
    assert.equal(
      one("SELECT ai_status FROM runs WHERE id=?", id).ai_status,
      "retry",
    );
    run("UPDATE runs SET ai_ready=0 WHERE id=?", id);
    globalThis.fetch = async (_url, options) => {
      const prompt = JSON.parse(JSON.parse(options.body).messages[1].content);
      assert.deepEqual(prompt, JSON.parse(report));
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                items: [
                  {
                    title: "Page description",
                    url: "https://example.com/",
                    category: "SEO",
                    action: "Write a unique page summary.",
                  },
                ],
              }),
            },
          },
        ],
      });
    };
    await work(true);
    r = one("SELECT * FROM runs WHERE id=?", id);
    assert.equal(r.ai_status, "complete");
    assert.equal(JSON.parse(r.ai).items.length, 1);
    tx(() => syncPlan(u, "Free", "active", token()));
    run("UPDATE runs SET ai_status='queued',ai_ready=0 WHERE id=?", id);
    assert.equal(claim(true), undefined);
  } finally {
    globalThis.fetch = actual;
    if (original === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = original;
  }
});
test("Stripe checks raw signatures and reconciles out-of-order deliveries against current subscription", async () => {
  const u = owner(),
    customer = "cus_test_local";
  run("UPDATE users SET customer=? WHERE id=?", customer, u);
  const signingKey = "whsec_local_fixture",
    sdk = new Stripe("sk_test_local_fixture");
  let current = "active",
    reads = 0;
  const hook = createWebhook(
    {
      webhooks: sdk.webhooks,
      subscriptions: {
        list: async () => {
          reads++;
          return {
            data: [
              {
                status: current,
                items: { data: [{ price: { id: "price_test_pro" } }] },
              },
            ],
          };
        },
      },
    },
    signingKey,
  );
  const response = { sendStatus: (code) => assert.equal(code, 200) };
  async function deliver(id, created, valid = true) {
    const raw = JSON.stringify({
      id,
      type: "customer.subscription.updated",
      created,
      data: { object: { customer } },
    });
    const header = sdk.webhooks.generateTestHeaderString({
      payload: raw,
      secret: valid ? signingKey : "whsec_invalid",
    });
    return hook(
      { body: Buffer.from(raw), headers: { "stripe-signature": header } },
      response,
    );
  }
  await assert.rejects(deliver("invalid", 5, false), /signature/);
  await deliver("evt_new", 20);
  assert.equal(one("SELECT plan FROM users WHERE id=?", u).plan, "Pro");
  await deliver("evt_new", 20);
  assert.equal(reads, 1);
  current = "canceled";
  await deliver("evt_delayed", 10);
  assert.equal(one("SELECT plan FROM users WHERE id=?", u).plan, "Free");
});
test("Pause and resume preserve the minimum time between scheduled runs", () => {
  const u = owner(),
    s = site(u);
  schedule();
  const initial = one("SELECT * FROM sites WHERE id=?", s);
  const input = { name: initial.name, url: initial.url, minutes: 1440 };
  saveSite(u, { ...input, active: false }, initial);
  saveSite(
    u,
    { ...input, active: true },
    one("SELECT * FROM sites WHERE id=?", s),
  );
  const latest = one("SELECT slot FROM runs WHERE site=?", s);
  assert.ok(
    one("SELECT due FROM sites WHERE id=?", s).due >= latest.slot + 86400000,
  );
});

test("Run history includes older runs without duplicating the page boundary", async () => {
  const request = client(),
    user = await signup(request),
    id = site(user.data.id);
  tx(() => {
    for (let i = 0; i < 205; i++)
      run(
        "INSERT INTO runs(site,revision,slot,status,ready) VALUES(?,1,?,'queued',0)",
        id,
        i,
      );
  });
  const first = (await request("/sites/" + id)).data;
  assert.equal(first.runs.length, 200);
  const second = (await request("/sites/" + id + "?before=" + first.nextBefore))
    .data;
  assert.equal(second.runs.length, 5);
  assert.equal(second.nextBefore, null);
  assert.equal(
    new Set([...first.runs, ...second.runs].map((r) => r.id)).size,
    205,
  );
  assert.equal((await request("/sites/" + id + "?before=invalid")).code, 400);
});
