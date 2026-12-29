import React, { useState } from "react";
import {
  Plus,
  Globe2,
  Activity,
  Timer,
  Radar,
  ChevronRight,
  Sparkles,
  ArrowLeft,
  Pencil,
  Pause,
  Play,
  Trash2,
  FileText,
} from "lucide-react";
import { api } from "./api.js";
import {
  limits,
  minimum,
  go,
  time,
  interval,
  Badge,
  ErrorBox,
  useLoad,
  Loading,
  Scores,
  Heading,
} from "./shared.jsx";
function SiteForm({ user, site, close, done }) {
  const [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  async function submit(e) {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget));
    body.minutes = Number(body.minutes);
    setBusy(true);
    try {
      await api(
        "/sites" + (site ? "/" + site.id : ""),
        site ? "PATCH" : "POST",
        body,
      );
      done();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="box formCard">
      <h2>{site ? "Edit website" : "Add website"}</h2>
      <form onSubmit={submit}>
        <label>
          Website name
          <input
            autoFocus
            name="name"
            maxLength={100}
            defaultValue={site?.name}
            required
            placeholder="Company website"
          />
        </label>
        <label>
          Public URL
          <input
            name="url"
            type="url"
            defaultValue={site?.url}
            required
            placeholder="https://example.com"
          />
        </label>
        <label>
          Audit interval (minutes)
          <input
            name="minutes"
            type="number"
            min={minimum[user.plan]}
            max={43200}
            defaultValue={Math.max(site?.minutes || 0, minimum[user.plan])}
            required
          />
        </label>
        <p>
          Minimum interval on {user.plan} is {interval(minimum[user.plan])}.
        </p>
        <ErrorBox error={err} />
        <div className="actions">
          <button type="button" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            {busy ? "Validating website…" : "Save website"}
          </button>
        </div>
      </form>
    </section>
  );
}
function SiteList({ user, page }) {
  const q = useLoad("/sites", true),
    [adding, setAdd] = useState(false);
  if (!q.data) return <Loading q={q} />;
  const sites = q.data,
    active = sites.filter((s) => s.active).length,
    scores = sites.map((s) => s.score).filter((n) => n != null);
  return (
    <>
      <Heading
        kicker="MONITORING"
        title={page === "overview" ? "Workspace overview" : "Websites"}
        action={
          <button className="primary" onClick={() => setAdd(true)}>
            <Plus size={16} /> Add website
          </button>
        }
      >
        {page === "overview"
          ? "Website health and monitoring activity at a glance."
          : "Manage the websites in your monitoring schedule."}
      </Heading>
      {adding && (
        <SiteForm
          user={user}
          close={() => setAdd(false)}
          done={() => {
            q.reload();
            setAdd(false);
          }}
        />
      )}
      {page === "overview" && (
        <div className="metrics">
          {[
            [Globe2, "Active websites", active],
            [
              Activity,
              "Average health",
              scores.length
                ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
                : "—",
            ],
            [Timer, "Minimum interval", interval(minimum[user.plan])],
          ].map(([Icon, t, v]) => (
            <article key={t}>
              <Icon />
              <small>{t}</small>
              <b>{v}</b>
            </article>
          ))}
        </div>
      )}
      {page === "overview" && scores.length > 0 && (
        <section className="box">
          <div className="boxTitle">
            <h2>Website health</h2>
            <Badge>Latest completed audits</Badge>
          </div>
          <ul className="healthChart">
            {sites
              .filter((s) => s.score != null)
              .sort((a, b) => a.score - b.score)
              .slice(0, 10)
              .map((s) => (
                <li key={s.id}>
                  <a href={"#site/" + s.id}>{s.name}</a>
                  <meter
                    aria-label={s.name + " health score"}
                    min="0"
                    max="100"
                    value={s.score}
                  />
                  <strong>{s.score}/100</strong>
                </li>
              ))}
          </ul>
        </section>
      )}
      <section className="box">
        <div className="boxTitle">
          <h2>Monitored websites</h2>
          <Badge>
            {active} /{" "}
            {Number.isFinite(limits[user.plan]) ? limits[user.plan] : "∞"}{" "}
            active
          </Badge>
        </div>
        {!sites.length ? (
          <div className="empty">
            <Radar />
            <h3>Your first audit starts here.</h3>
            <p>Add a public website to start tracking its health.</p>
            <button onClick={() => setAdd(true)}>Add your first website</button>
          </div>
        ) : (
          sites.map((s) => (
            <a className="row siteRow" key={s.id} href={"#site/" + s.id}>
              <span className="tile">
                <Globe2 />
              </span>
              <span className="grow">
                <strong>{s.name}</strong>
                <small>{new URL(s.url).hostname}</small>
              </span>
              <Badge>{s.active ? s.status || "scheduled" : "paused"}</Badge>
              <b>{s.score ?? "—"}</b>
              <ChevronRight size={16} />
            </a>
          ))
        )}
      </section>
    </>
  );
}
function Report({ site, id }) {
  const q = useLoad("/sites/" + site + "/runs/" + id, true);
  if (!q.data) return <Loading q={q} />;
  const { report: r, ai, ai_status, status, error } = q.data;
  return (
    <section className="box report">
      <div className="boxTitle">
        <h2>Audit report #{id}</h2>
        <Badge>{status}</Badge>
      </div>
      {!r ? (
        <p>{error || "The worker is processing this run."}</p>
      ) : (
        <>
          <div className="reportLead">
            <strong>
              {r.overall}
              <em>/100</em>
            </strong>
            <span>
              Overall health
              <br />
              {r.pages.length} pages audited
            </span>
          </div>
          <Scores categories={r.categories} />
          <h3>Findings · {r.issues.length}</h3>
          {r.issues.map((x, i) => (
            <div className="row" key={i}>
              <span className="grow">
                <strong>{x.title}</strong>
                <small>{x.url}</small>
              </span>
              <span className="badge severity" data-level={x.severity}>
                {x.severity}
              </span>
            </div>
          ))}
          {!r.issues.length && <p>No issues detected by these checks.</p>}
          <h3>AI recommendations</h3>
          {ai ? (
            <>
              <small>{ai.provider}</small>
              {ai.items.map((a, i) => (
                <div className="suggestion" key={i}>
                  <Sparkles size={17} />
                  <div>
                    <strong>{a.title}</strong>
                    <p>{a.action}</p>
                    <small>{a.url}</small>
                  </div>
                </div>
              ))}
              {!ai.items.length && <p>No changes suggested for this report.</p>}
            </>
          ) : (
            <p>
              {ai_status === "ineligible"
                ? "AI suggestions require an eligible paid-plan run."
                : "Recommendation status · " + ai_status}
            </p>
          )}
          <h3>Page evidence</h3>
          {r.pages.map((p) => (
            <details key={p.url}>
              <summary>{p.title || p.url}</summary>
              <p>{p.url}</p>
              <pre>{JSON.stringify(p, null, 2)}</pre>
            </details>
          ))}
          <p>
            Robots file {r.robots ? "available" : "unavailable"} · Sitemap{" "}
            {r.sitemap ? "available" : "unavailable"}
          </p>
        </>
      )}
    </section>
  );
}
function Detail({ id, user, runId }) {
  const [pages, setPages] = useState([]);
  const before = pages.at(-1);
  const q = useLoad("/sites/" + id + (before ? "?before=" + before : ""), true),
    [edit, setEdit] = useState(false),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  if (!q.data) return <Loading q={q} />;
  const { site: s, runs } = q.data;
  async function change(del = false) {
    if (del && !confirm("Delete this website and its audit history?")) return;
    setBusy(true);
    setErr("");
    try {
      await api(
        "/sites/" + id,
        del ? "DELETE" : "PATCH",
        del ? undefined : { active: !s.active },
      );
      if (del) go("websites");
      else q.reload();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <a className="back" href="#websites">
        <ArrowLeft size={15} /> Websites
      </a>
      <Heading kicker="WEBSITE DETAIL" title={s.name}>
        {s.url}
      </Heading>
      <div className="actions">
        <button disabled={busy} onClick={() => setEdit(!edit)}>
          <Pencil /> Edit
        </button>
        <button disabled={busy} onClick={() => change()}>
          {s.active ? <Pause /> : <Play />}
          {busy ? "Updating…" : s.active ? "Pause" : "Resume"}
        </button>
        <button
          className="icon"
          aria-label="Delete website"
          disabled={busy}
          onClick={() => change(true)}
        >
          <Trash2 />
        </button>
      </div>
      <ErrorBox error={err} />
      {edit && (
        <SiteForm
          site={s}
          user={user}
          close={() => setEdit(false)}
          done={() => {
            setEdit(false);
            q.reload();
          }}
        />
      )}
      <section className="box">
        <div className="boxTitle">
          <h2>Run history</h2>
          <Badge>{s.active ? "Every " + interval(s.minutes) : "Paused"}</Badge>
        </div>
        <p>
          {s.active
            ? "Next scheduled audit · " + time(s.due)
            : "Monitoring paused"}
        </p>
        {runs.map((r) => (
          <a key={r.id} className="row" href={"#site/" + id + "/" + r.id}>
            <FileText size={17} />
            <span className="grow">
              <strong>Audit #{r.id}</strong>
              <small>
                {time(r.slot)} · Attempt {r.tries}
              </small>
            </span>
            <Badge>{r.status}</Badge>
            <b>{r.score ?? "—"}</b>
            <ChevronRight size={15} />
          </a>
        ))}
        {(before || q.data.nextBefore) && (
          <div className="actions">
            {before && (
              <button onClick={() => setPages(pages.slice(0, -1))}>
                Newer runs
              </button>
            )}
            {q.data.nextBefore && (
              <button onClick={() => setPages([...pages, q.data.nextBefore])}>
                Older runs
              </button>
            )}
          </div>
        )}
        {!runs.length && (
          <p>Your first run will appear when the worker picks it up.</p>
        )}
      </section>
      {(runId || runs[0]) && <Report site={id} id={runId || runs[0].id} />}
    </>
  );
}

export { SiteList, Detail };
