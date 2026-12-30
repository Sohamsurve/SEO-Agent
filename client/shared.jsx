import React, { useState, useEffect, useCallback } from "react";
import { Layers3, Sun, Moon, ArrowRight } from "lucide-react";
import { api } from "./api.js";
const limits = { Free: 1, Pro: 10, Business: Infinity },
  minimum = { Free: 1440, Pro: 60, Business: 15 };
const go = (p) => {
  location.hash = p;
};
const time = (n) =>
  n
    ? new Date(n).toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
const interval = (n) =>
  n % 1440 === 0 ? n / 1440 + "d" : n % 60 === 0 ? n / 60 + "h" : n + "m";
function Logo() {
  return (
    <a className="brand" href="#home">
      <span className="mark">
        <Layers3 size={23} />
      </span>
      FlowPilot
    </a>
  );
}
function Theme() {
  const [dark, set] = useState(localStorage.theme === "dark");
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.theme = dark ? "dark" : "light";
  }, [dark]);
  return (
    <button
      className="icon"
      aria-label="Toggle color theme"
      onClick={() => set(!dark)}
    >
      {dark ? <Sun /> : <Moon />}
    </button>
  );
}
function Badge({ children }) {
  return <span className="badge">{children}</span>;
}
function ErrorBox({ error }) {
  return error ? (
    <p role="alert" className="error">
      {error}
    </p>
  ) : null;
}
function useLoad(path, poll = false) {
  const [snapshot, set] = useState({});
  const [tick, bump] = useState(0);
  const reload = useCallback(() => bump((x) => x + 1), []);
  useEffect(() => {
    let live = true;
    if (!path) return;
    let timer;
    async function get() {
      try {
        const data = await api(path);
        if (live) set({ path, data });
      } catch (e) {
        if (live) set({ path, error: e.message });
      } finally {
        if (live && poll) timer = setTimeout(get, 3500);
      }
    }
    get();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [path, poll, tick]);
  return { ...(snapshot.path === path ? snapshot : {}), reload };
}
function Loading({ q }) {
  return q.error ? (
    <section>
      <ErrorBox error={q.error} />
      <button onClick={q.reload}>Try again</button>
    </section>
  ) : (
    <p role="status">Loading workspace…</p>
  );
}
function Scores({ categories }) {
  return (
    <div className="scores">
      {Object.entries(categories).map(([label, n]) => (
        <div key={label}>
          <span>{label}</span>
          <i>
            <b style={{ width: n + "%" }} />
          </i>
          <strong>{n}</strong>
        </div>
      ))}
    </div>
  );
}
function Pricing({ buy, user, busy, hostedPrices }) {
  return (
    <div className="plans">
      {["Free", "Pro", "Business"].map((p, i) => (
        <article key={p}>
          <h3>{p}</h3>
          <h2>
            {hostedPrices
              ? i
                ? "Monthly INR plan"
                : "₹0"
              : "$" + [0, 9, 29][i]}
            <em>{hostedPrices && i ? " · price on Razorpay" : " / month"}</em>
          </h2>
          <p>
            {
              [
                "One monitored website",
                "10 monitored websites",
                "Unlimited monitored websites",
              ][i]
            }
          </p>
          <p>
            {["Daily audits", "Hourly audits", "Audits every 15 minutes"][i]}
          </p>
          <dl className="entitlements">
            <div>
              <dt>Audit reports</dt>
              <dd>Included</dd>
            </div>
            <div>
              <dt>AI suggestions</dt>
              <dd>{i > 0 ? "Included" : "Unavailable"}</dd>
            </div>
            <div>
              <dt>Priority queue</dt>
              <dd>{p === "Business" ? "Included" : "Standard queue"}</dd>
            </div>
          </dl>
          <button disabled={busy || user?.plan === p} onClick={() => buy(p)}>
            {user?.plan === p
              ? "Current plan"
              : user
                ? "Select " + p
                : "Get started"}{" "}
            <ArrowRight size={15} />
          </button>
        </article>
      ))}
    </div>
  );
}
function Heading({ kicker, title, children, action }) {
  return (
    <div className="heading">
      <div>
        <small>{kicker}</small>
        <h1>{title}</h1>
        {children && <p>{children}</p>}
      </div>
      {action}
    </div>
  );
}

export {
  limits,
  minimum,
  go,
  time,
  interval,
  Logo,
  Theme,
  Badge,
  ErrorBox,
  useLoad,
  Loading,
  Scores,
  Pricing,
  Heading,
};
