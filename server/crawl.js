import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
import robotsParser from "robots-parser";
import { parse } from "parse5";
import { fail } from "./db.js";

export const agent = "FlowPilotBot/1.0";
export function normalize(input) {
  let u;
  try {
    u = new URL(input);
  } catch {
    fail(400, "Enter a complete HTTP or HTTPS URL.");
  }
  if (
    !["http:", "https:"].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.port ||
    u.href.length > 2048
  )
    fail(400, "Use a public HTTP or HTTPS website on its default port.");
  u.hash = "";
  return u.href;
}
export function publicAddress(address) {
  try {
    const ip = ipaddr.parse(address);
    return (
      ip.range() === "unicast" &&
      (ip.kind() === "ipv4" || ip.match(ipaddr.IPv6.parseCIDR("2000::/3")))
    );
  } catch {
    return false;
  }
}
function deadline(p, ms) {
  let id;
  return Promise.race([
    p,
    new Promise((_, reject) => {
      id = setTimeout(() => reject(new Error("DNS lookup timed out.")), ms);
    }),
  ]).finally(() => clearTimeout(id));
}
export async function fetchPage(input, { origin, allowed = () => true } = {}) {
  let url = normalize(input);
  const start = Date.now();
  for (let i = 0; i <= 4; i++) {
    const u = new URL(url);
    if ((origin && u.origin !== origin) || !allowed(url))
      throw new Error("Page outside crawl policy.");
    const host = u.hostname.replace(/^\[|\]$/g, "");
    let addresses;
    try {
      addresses = isIP(host)
        ? [{ address: host, family: isIP(host) }]
        : await deadline(dns.lookup(host, { all: true }), 5000);
    } catch {
      throw new Error("Website hostname could not be resolved.");
    }
    if (!addresses.length || addresses.some((a) => !publicAddress(a.address)))
      throw new Error("Only publicly routable websites are allowed.");
    const addr = addresses.find((a) => a.family === 4) || addresses[0];
    const result = await new Promise((resolve, reject) => {
      const request = (u.protocol === "https:" ? https : http).get(
        u,
        {
          agent: false,
          autoSelectFamily: false,
          family: addr.family,
          lookup: (_h, opts, cb) =>
            opts.all ? cb(null, [addr]) : cb(null, addr.address, addr.family),
          headers: {
            "User-Agent": agent,
            Accept: "text/html,application/xml,text/plain,*/*",
            "Accept-Encoding": "identity",
          },
        },
        (res) => {
          const chunks = [];
          let bytes = 0;
          res.on("error", reject);
          res.on("data", (chunk) => {
            bytes += chunk.length;
            if (bytes > 2097152)
              request.destroy(new Error("Response exceeds the 2 MiB limit."));
            else chunks.push(chunk);
          });
          res.on("end", () =>
            resolve({
              url,
              status: res.statusCode,
              headers: res.headers,
              body: Buffer.concat(chunks).toString("utf8"),
              bytes,
              ms: Date.now() - start,
              redirects: i,
            }),
          );
        },
      );
      const timer = setTimeout(
        () => request.destroy(new Error("Website request timed out.")),
        8000,
      );
      request.on("close", () => clearTimeout(timer));
      request.on("error", reject);
    });
    if (
      [301, 302, 303, 307, 308].includes(result.status) &&
      result.headers.location
    ) {
      url = normalize(new URL(result.headers.location, url).href);
      continue;
    }
    return result;
  }
  throw new Error("Website redirected too many times.");
}
export async function validateSite(url) {
  try {
    const p = await fetchPage(url);
    if (p.status < 200 || p.status >= 300 || !isHTML(p))
      throw new Error("Website must return a successful HTML page.");
    return p.url;
  } catch (e) {
    fail(
      400,
      "Website validation failed. " +
        (e.code ? "Connection unavailable." : e.message),
    );
  }
}
const isHTML = (p) =>
  /text\/html|application\/xhtml/i.test(p.headers["content-type"] || "");
function* nodes(root) {
  const pending = [root];
  while (pending.length) {
    const node = pending.pop();
    yield node;
    for (let i = (node.childNodes?.length || 0) - 1; i >= 0; i--)
      pending.push(node.childNodes[i]);
  }
}
function textOf(node) {
  let value = "";
  for (const child of nodes(node))
    if (child.nodeName === "#text") value += child.value;
  return value.trim();
}
function navigationLink(href, base) {
  try {
    const url = new URL(href, base);
    url.hash = "";
    if (
      url.origin === base.origin &&
      !url.search &&
      !url.username &&
      !url.password &&
      !/logout|signout|delete|remove|unsubscribe|\.(pdf|png|jpe?g|webp|svg|zip|mp\d|xml|json|css|js)$/i.test(
        url.pathname,
      )
    )
      return url.href;
  } catch {
    /* Invalid anchor destinations are omitted. */
  }
}
export function inspect(p) {
  const base = new URL(p.url),
    internal = new Set();
  const page = {
    url: p.url,
    status: p.status,
    responseMs: p.ms,
    bytes: p.bytes,
    https: base.protocol === "https:",
    redirects: p.redirects,
    title: "",
    description: "",
    h1: 0,
    headings: [],
    headingSkips: 0,
    images: 0,
    missingAlt: 0,
    emptyAlt: 0,
    lang: "",
    schema: false,
    internalLinks: [],
    scripts: 0,
  };
  let previous = 0;
  for (const node of nodes(parse(p.body))) {
    if (!node.tagName) continue;
    const attrs = Object.fromEntries(node.attrs.map((a) => [a.name, a.value]));
    if (attrs.itemtype?.includes("schema.org")) page.schema = true;
    if (/^h[1-6]$/.test(node.tagName)) {
      const level = Number(node.tagName[1]);
      if (level === 1) page.h1++;
      if (previous && level > previous + 1) page.headingSkips++;
      previous = level;
      if (page.headings.length < 40)
        page.headings.push({ level, text: textOf(node).slice(0, 100) });
    }
    switch (node.tagName) {
      case "html":
        page.lang = attrs.lang || "";
        break;
      case "title":
        if (!page.title) page.title = textOf(node).slice(0, 180);
        break;
      case "meta":
        if (attrs.name?.toLowerCase() === "description" && !page.description)
          page.description = (attrs.content || "").trim().slice(0, 300);
        break;
      case "a":
        if (attrs.href && internal.size < 100) {
          const link = navigationLink(attrs.href, base);
          if (link) internal.add(link);
        }
        break;
      case "img":
        page.images++;
        if (attrs.alt === undefined) page.missingAlt++;
        else if (!attrs.alt) page.emptyAlt++;
        break;
      case "script":
        if (attrs.src) page.scripts++;
        if (attrs.type === "application/ld+json") {
          try {
            const data = JSON.parse(textOf(node));
            if (JSON.stringify(data).includes("schema.org")) page.schema = true;
          } catch {
            /* Malformed structured data supplies no schema evidence. */
          }
        }
        break;
    }
  }
  page.internalLinks = [...internal];
  return page;
}
export function score(pages, robots, sitemap, broken) {
  const issues = [];
  const add = (category, title, url, severity = "medium") =>
    issues.push({ category, title, url, severity });
  for (const p of pages) {
    if (!p.https)
      add("Performance", "Serve this page over HTTPS", p.url, "high");
    if (p.responseMs > 1500) add("Performance", "Slow HTTP response", p.url);
    if (p.bytes > 250000) add("Performance", "Large HTML payload", p.url);
    if (p.scripts > 20) add("Performance", "Many external scripts", p.url);
    if (!p.title || p.title.length > 65)
      add("SEO", "Review the page title", p.url);
    if (!p.description) add("SEO", "Missing meta description", p.url);
    if (!p.schema) add("SEO", "Missing structured data", p.url, "low");
    if (p.h1 !== 1)
      add("Content", "Provide one descriptive main heading", p.url);
    if (!p.internalLinks.length)
      add("Content", "No internal navigation links found", p.url, "low");
    if (p.missingAlt)
      add("Accessibility", "Images missing alt attributes", p.url, "high");
    if (p.headingSkips) add("Accessibility", "Skipped heading level", p.url);
    if (!p.lang) add("Accessibility", "Missing document language", p.url);
  }
  if (!robots) add("SEO", "Robots file unavailable", pages[0].url, "low");
  if (!sitemap) add("SEO", "Sitemap unavailable", pages[0].url, "low");
  for (const b of broken)
    add("Content", "Internal link returned " + b.status, b.url);
  const categories = Object.fromEntries(
    ["Performance", "SEO", "Accessibility", "Content"].map((c) => [
      c,
      Math.max(
        0,
        100 -
          Math.round(
            issues
              .filter((x) => x.category === c)
              .reduce(
                (a, x) => a + { high: 25, medium: 15, low: 7 }[x.severity],
                0,
              ) / pages.length,
          ),
      ),
    ]),
  );
  return {
    categories,
    overall: Math.round(
      Object.values(categories).reduce((a, b) => a + b, 0) / 4,
    ),
    issues,
  };
}
export async function audit(url, request = fetchPage) {
  const origin = new URL(url).origin,
    robotURL = origin + "/robots.txt",
    r = await request(robotURL, { origin });
  if (
    r.status !== 404 &&
    r.status !== 410 &&
    (r.status < 200 || r.status >= 300)
  )
    throw new Error(
      "Unable to read crawl permissions (HTTP " + r.status + ").",
    );
  const robotOK = r.status === 200 && !isHTML(r),
    robot = robotsParser(robotURL, robotOK ? r.body : "");
  const allowed = (u) => robot.isAllowed(u, "FlowPilotBot") !== false;
  if (!allowed(url)) throw new Error("Monitoring is disallowed by robots.txt.");
  const delay = Math.max(
    200,
    (robot.getCrawlDelay("FlowPilotBot") || 0) * 1000,
  );
  if (delay > 5000)
    throw new Error("Requested crawl delay exceeds the worker budget.");
  const get = async (u) => {
    await new Promise((ok) => setTimeout(ok, delay));
    return request(u, { origin, allowed });
  };
  const mapURL =
    robot.getSitemaps().find((s) => {
      try {
        return new URL(s).origin === origin;
      } catch {
        return false;
      }
    }) || origin + "/sitemap.xml";
  const map = allowed(mapURL) ? await get(mapURL) : null;
  const pages = [],
    broken = [],
    todo = [url],
    seen = new Set(todo);
  let count = 0;
  while (todo.length && count < 6) {
    const next = todo.shift();
    if (!allowed(next)) continue;
    count++;
    const p = await get(next);
    if (p.status < 200 || p.status >= 300 || !isHTML(p)) {
      if (!pages.length || [401, 403, 429].includes(p.status))
        throw new Error(
          "Website unavailable or blocked (HTTP " + p.status + ").",
        );
      broken.push({ url: next, status: p.status });
      continue;
    }
    if (pages.some((page) => page.url === p.url)) continue;
    const page = inspect(p);
    pages.push(page);
    for (const link of page.internalLinks)
      if (!seen.has(link)) {
        seen.add(link);
        todo.push(link);
      }
  }
  if (!pages.length) throw new Error("No eligible HTML pages.");
  const sitemap = Boolean(
    map?.status === 200 && /<(?:urlset|sitemapindex)\b/i.test(map.body),
  );
  return {
    checkedAt: new Date().toISOString(),
    pages,
    robots: robotOK,
    sitemap,
    broken,
    ...score(pages, robotOK, sitemap, broken),
  };
}
