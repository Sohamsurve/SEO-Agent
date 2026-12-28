import React, { useState, useEffect, useCallback } from "react";
import { createRoot } from "react-dom/client";
import {
  PanelTop,
  Globe2,
  Wallet,
  Settings,
  Shield,
  Menu,
  X,
  LogOut,
} from "lucide-react";
import { api } from "./api.js";
import "./style.css";
import { Logo, Theme, Badge, ErrorBox, Heading, go } from "./shared.jsx";
import { Landing, Auth } from "./public.jsx";
import { Detail, SiteList } from "./websites.jsx";
import { Admin, Checkout, Billing } from "./account.jsx";
function App() {
  const [route, setRoute] = useState(location.hash.slice(1) || "home"),
    [user, setUser] = useState(),
    [menu, setMenu] = useState(false),
    [err, setErr] = useState("");
  const refresh = useCallback(async () => {
    try {
      const u = await api("/me");
      setUser(u);
      setErr("");
    } catch (e) {
      if (e.status === 401) setUser(null);
      else setErr(e.message);
    }
  }, []);
  useEffect(() => {
    refresh();
    const navigate = () => {
      setRoute(location.hash.slice(1) || "home");
      setMenu(false);
      window.scrollTo(0, 0);
    };
    const expired = () => {
      setUser(null);
      go("login");
    };
    window.addEventListener("hashchange", navigate);
    window.addEventListener("expired", expired);
    return () => {
      window.removeEventListener("hashchange", navigate);
      window.removeEventListener("expired", expired);
    };
  }, [refresh]);
  const [page, sub, third] = route.split("/");
  useEffect(() => {
    if (["features", "pricing"].includes(page))
      document.getElementById(page)?.scrollIntoView();
  }, [page]);
  if (["home", "features", "pricing"].includes(page))
    return <Landing user={user} />;
  if (["signup", "login", "forgot", "reset"].includes(page))
    return <Auth key={page} page={page} token={sub} onUser={setUser} />;
  if (err)
    return (
      <main>
        <ErrorBox error={err} />
        <button onClick={refresh}>Reconnect</button>
      </main>
    );
  if (user === undefined) return <main>Loading workspace…</main>;
  if (!user) return <Auth page="login" onUser={setUser} />;
  const nav = [
    ["overview", PanelTop, "Overview"],
    ["websites", Globe2, "Websites"],
    ["billing", Wallet, "Plans & billing"],
    ["account", Settings, "Account"],
    ...(user.role === "admin" ? [["admin", Shield, "Admin"]] : []),
  ];
  return (
    <div className="shell">
      <aside className={menu ? "open" : ""}>
        <Logo />
        <small>WORKSPACE</small>
        <nav>
          {nav.map(([hash, Icon, label]) => (
            <a
              key={hash}
              className={
                page === hash || (page === "site" && hash === "websites")
                  ? "selected"
                  : ""
              }
              href={"#" + hash}
            >
              <Icon size={18} />
              {label}
            </a>
          ))}
        </nav>
        <div className="profile">
          <b>{user.name.slice(0, 1).toUpperCase()}</b>
          <div>
            <strong>{user.name}</strong>
            <small>{user.plan} workspace</small>
          </div>
        </div>
      </aside>
      <div className="workspace">
        <header>
          <button
            className="mobile icon"
            aria-label="Toggle navigation"
            onClick={() => setMenu(!menu)}
          >
            {menu ? <X /> : <Menu />}
          </button>
          <small>
            Workspace /{" "}
            {nav.find((n) => n[0] === page)?.[2] || "Website detail"}
          </small>
          <div>
            <Theme />
            <button
              className="icon"
              aria-label="Sign out"
              onClick={async () => {
                try {
                  await api("/auth/logout", "POST");
                  setUser(null);
                  go("login");
                } catch (e) {
                  setErr(e.message);
                }
              }}
            >
              <LogOut />
            </button>
          </div>
        </header>
        <main key={page + "/" + (page === "site" ? sub : "")}>
          {["overview", "websites"].includes(page) ? (
            <SiteList user={user} page={page} />
          ) : page === "site" ? (
            <Detail id={sub} runId={third} user={user} />
          ) : page === "billing" ? (
            <Billing user={user} sub={sub} refresh={refresh} />
          ) : page === "checkout" ? (
            <Checkout id={sub} refresh={refresh} />
          ) : page === "admin" && user.role === "admin" ? (
            <Admin />
          ) : page === "account" ? (
            <section className="box">
              <Heading kicker="PROFILE" title={user.name} />
              <p>{user.email}</p>
              <Badge>{user.plan} plan</Badge>
              <p>
                <a href="#forgot">Reset password</a>
              </p>
            </section>
          ) : (
            <p>Page unavailable for this account.</p>
          )}
        </main>
      </div>
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
