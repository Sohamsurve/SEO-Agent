import React, { useState } from "react";
import {
  Radar,
  ScanLine,
  Timer,
  Sparkles,
  ArrowRight,
  ArrowUpRight,
} from "lucide-react";
import preview from "./preview.json";
import { api } from "./api.js";
import { Logo, Theme, go, Scores, Pricing, ErrorBox } from "./shared.jsx";
function Preview() {
  return (
    <div className="preview">
      <div className="previewTop">
        <span>
          <Radar size={17} /> Audit snapshot
        </span>
        <span className="live">
          <i /> Completed
        </span>
      </div>
      <div className="previewMain">
        <small>MONITORED WEBSITE</small>
        <h3>{preview.host}</h3>
        <div className="dial" style={{ "--score": preview.overall + "%" }}>
          <div>
            <strong>{preview.overall}</strong>
            <small>HEALTH SCORE</small>
          </div>
        </div>
        <Scores categories={preview.categories} />
      </div>
      <div className="previewFoot">
        <span>{preview.pages} pages audited</span>
        <span>{new Date(preview.date).toLocaleDateString()}</span>
      </div>
    </div>
  );
}
const features = [
  [
    ScanLine,
    "Website audits",
    "Inspect HTTP responses, metadata, headings, image descriptions and internal links.",
  ],
  [
    Timer,
    "Scheduled monitoring",
    "Keep a history of website health with persistent, plan-based audit schedules.",
  ],
  [
    Sparkles,
    "AI recommendations",
    "Turn measured issues into specific edits for your next website update.",
  ],
];
function Landing({ user }) {
  const dest = user ? "overview" : "signup";
  return (
    <>
      <header className="publicNav">
        <Logo />
        <nav>
          <a href="#features">Features</a>
          <a href="#pricing">Pricing</a>
          <Theme />
          <a href={user ? "#overview" : "#login"}>
            {user ? "Workspace" : "Sign in"}
          </a>
        </nav>
      </header>
      <main className="publicMain">
        <section className="hero">
          <div>
            <div className="eyebrow">
              <i /> WEBSITE INTELLIGENCE
            </div>
            <h1>
              See what your
              <br />
              website <span>needs next.</span>
            </h1>
            <p>
              Monitor website health, trace issues to the page, and turn every
              audit into a focused list of improvements.
            </p>
            <a className="primary" href={"#" + dest}>
              {user ? "Open workspace" : "Create your workspace"}{" "}
              <ArrowRight size={17} />
            </a>
            <a className="textlink" href="#features">
              Explore audits <ArrowUpRight size={15} />
            </a>
          </div>
          <Preview />
        </section>
        <section id="features">
          <div className="eyebrow">THE TOOLKIT</div>
          <h2>From scan to next step.</h2>
          <div className="featureGrid">
            {features.map(([Icon, t, d]) => (
              <article key={t}>
                <Icon />
                <h3>{t}</h3>
                <p>{d}</p>
              </article>
            ))}
          </div>
        </section>
        <section id="pricing">
          <h2>Choose your monitoring plan.</h2>
          <p>Monthly demo pricing. Checkout runs in test mode.</p>
          <Pricing buy={() => go(dest)} />
        </section>
        <section>
          <h2>Questions</h2>
          {[
            [
              "What does an audit cover?",
              "FlowPilot reads the homepage and up to five internal pages, subject to robots.txt rules.",
            ],
            [
              "How do I start monitoring?",
              "Create an account, add a public website and choose a schedule. The worker picks it up automatically.",
            ],
            [
              "What happens if I downgrade?",
              "Your oldest eligible sites stay active. Excess sites pause and all previous reports are preserved.",
            ],
          ].map(([a, b]) => (
            <details key={a}>
              <summary>{a}</summary>
              <p>{b}</p>
            </details>
          ))}
        </section>
      </main>
      <footer>
        <Logo />
        <a href={"#" + dest}>
          Open FlowPilot <ArrowRight size={15} />
        </a>
      </footer>
    </>
  );
}
function Auth({ page, token, onUser }) {
  const [err, setErr] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const title = {
    signup: "Create your workspace",
    login: "Welcome back",
    forgot: "Reset your password",
    reset: "Choose a new password",
  }[page];
  async function submit(e) {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget));
    if (body.confirm !== undefined && body.confirm !== body.password) {
      setErr("Passwords must match.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const data = await api("/auth/" + page, "POST", { ...body, token });
      if (["login", "signup"].includes(page)) {
        onUser(data);
        go("overview");
      } else if (page === "reset") {
        go("login");
      } else setNotice(data.message);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth">
      <Logo />
      <section>
        <small>FLOWPILOT WORKSPACE</small>
        <h1>{title}</h1>
        <form onSubmit={submit}>
          {page === "signup" && (
            <label>
              Full name
              <input name="name" autoComplete="name" maxLength={100} required />
            </label>
          )}
          {page !== "reset" && (
            <label>
              Email address
              <input type="email" name="email" autoComplete="email" required />
            </label>
          )}
          {page !== "forgot" && (
            <label>
              Password
              <input
                type="password"
                name="password"
                minLength={page === "login" ? 1 : 10}
                required
                autoComplete={
                  page === "login" ? "current-password" : "new-password"
                }
              />
            </label>
          )}
          {["signup", "reset"].includes(page) && (
            <label>
              Confirm password
              <input
                name="confirm"
                type="password"
                required
                autoComplete="new-password"
              />
            </label>
          )}
          <ErrorBox error={err} />
          {notice && <p role="status">{notice}</p>}
          <button className="primary" disabled={busy}>
            {busy
              ? "Please wait…"
              : page === "login"
                ? "Sign in"
                : page === "forgot"
                  ? "Send reset link"
                  : title}
            <ArrowRight size={16} />
          </button>
        </form>
        <p>
          <a href={page === "login" ? "#signup" : "#login"}>
            {page === "login" ? "Create an account" : "Back to sign in"}
          </a>
          {page === "login" && (
            <>
              {" "}
              · <a href="#forgot">Forgot password?</a>
            </>
          )}
        </p>
      </section>
    </main>
  );
}

export { Landing, Auth };
