import React, { useState, useEffect } from "react";
import { api } from "./api.js";
import {
  go,
  time,
  Badge,
  ErrorBox,
  useLoad,
  Loading,
  Pricing,
  Heading,
} from "./shared.jsx";
function Billing({ user, sub, refresh }) {
  const q = useLoad("/billing", true),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (sub === "success") {
      const t = setInterval(refresh, 3500);
      return () => clearInterval(t);
    }
  }, [sub, refresh]);
  useEffect(() => {
    if (q.data && (q.data.plan !== user.plan || q.data.state !== user.billing))
      refresh();
  }, [q.data, user.plan, user.billing, refresh]);
  async function buy(plan) {
    if (
      q.data?.provider === "razorpay" &&
      plan === "Free" &&
      !confirm(
        "Cancel this Razorpay subscription immediately and use Free limits?",
      )
    )
      return;
    setErr("");
    setBusy(true);
    try {
      const r = await api("/billing/checkout", "POST", { plan });
      location.assign(r.url);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }
  if (!q.data) return <Loading q={q} />;
  return (
    <>
      <Heading kicker="ACCOUNT" title="Plans & billing">
        Current plan · {user.plan} / {user.billing}
      </Heading>
      <Badge>
        {q.data.provider === "mock"
          ? "Mock checkout · no payment required"
          : q.data.provider === "razorpay"
            ? "Razorpay test mode"
            : "Stripe test mode"}
      </Badge>
      {sub && (
        <p>
          {sub === "cancel"
            ? "Checkout cancelled."
            : "Checkout returned. Your plan reflects the latest billing event."}
        </p>
      )}
      <ErrorBox error={err} />
      {q.data.provider === "razorpay" && (
        <p>
          Authorize payment on Razorpay, then return here to see your updated
          plan. Test subscriptions run for up to 12 monthly charges.
        </p>
      )}
      <Pricing
        user={user}
        buy={buy}
        busy={busy}
        hostedPrices={q.data.provider === "razorpay"}
      />
      {q.data.provider === "razorpay" &&
        q.data.hasSubscription &&
        user.plan === "Free" && (
          <button disabled={busy} onClick={() => buy("Free")}>
            Cancel pending subscription
          </button>
        )}
      <section className="box">
        <h2>Billing history</h2>
        {q.data.history.length ? (
          q.data.history.map((e, i) => (
            <div className="row" key={i}>
              <strong className="grow">{e.plan}</strong>
              <Badge>{e.state}</Badge>
              <small>{time(e.created)}</small>
            </div>
          ))
        ) : (
          <p>Billing events will appear here after checkout.</p>
        )}
      </section>
    </>
  );
}
function Checkout({ id, refresh }) {
  const q = useLoad("/billing/checkout/" + id),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  async function pay(outcome) {
    setBusy(true);
    try {
      await api("/billing/checkout/" + id, "POST", { outcome });
      await refresh();
      go("billing");
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }
  if (!q.data) return <Loading q={q} />;
  return (
    <section className="box formCard">
      <Badge>Mock payment gateway</Badge>
      <h1>{q.data.plan} checkout</h1>
      <p>
        This test checkout synchronizes your subscription through a signed
        callback. No card details required.
      </p>
      <ErrorBox error={err} />
      <div className="actions">
        <button
          className="primary"
          disabled={busy || q.data.done}
          onClick={() => pay("paid")}
        >
          {q.data.plan === "Free" ? "Confirm downgrade" : "Pay in test mode"}
        </button>
        <button disabled={busy || q.data.done} onClick={() => pay("failed")}>
          Simulate failure
        </button>
        <a href="#billing">Cancel</a>
      </div>
    </section>
  );
}
function Admin() {
  const q = useLoad("/admin/users"),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  if (!q.data) return <Loading q={q} />;
  async function toggle(u) {
    setBusy(true);
    try {
      await api("/admin/users/" + u.id, "PATCH", { disabled: !u.disabled });
      q.reload();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Heading kicker="ADMINISTRATION" title="Accounts" />
      <ErrorBox error={err} />
      <section className="box">
        {q.data.map((u) => (
          <div className="row" key={u.id}>
            <span className="grow">
              <strong>{u.name}</strong>
              <small>
                {u.email} · {u.plan}
              </small>
            </span>
            <button
              disabled={busy || u.role === "admin"}
              onClick={() => toggle(u)}
            >
              {u.disabled ? "Enable" : "Disable"}
            </button>
          </div>
        ))}
      </section>
    </>
  );
}

export { Billing, Checkout, Admin };
