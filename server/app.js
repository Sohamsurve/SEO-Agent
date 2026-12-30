import express from "express";
import helmet from "helmet";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { one, dir } from "./db.js";
import auth, { protect } from "./auth.js";
import { billing, webhook, razorpay } from "./billing.js";
import { sites } from "./sites.js";
export const app = express(),
  origin = process.env.APP_ORIGIN || "http://localhost:3000";
if (process.env.NODE_ENV === "production") {
  if (!process.env.APP_ORIGIN?.startsWith("https://"))
    throw Error("Set APP_ORIGIN to your public HTTPS origin.");
  process.env.RESET_MAILBOX ||= path.join(dir, "reset-mailbox.jsonl");
}
app.disable("x-powered-by");
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        "upgrade-insecure-requests":
          process.env.NODE_ENV === "production" ? [] : null,
      },
    },
  }),
);
app.post(
  "/api/stripe/webhook",
  express.raw({ type: "application/json" }),
  webhook,
);
if (razorpay)
  app.post(
    "/api/razorpay/webhook",
    express.raw({ type: "application/json" }),
    razorpay.webhook,
  );
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (
    !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
    ((req.get("origin") && req.get("origin") !== origin) ||
      req.get("x-flowpilot") !== "1")
  )
    return res.status(403).json({ error: "Request origin is not allowed." });
  next();
});
app.use(express.json({ limit: "24kb" }));
app.get("/api/health", (_req, res) =>
  res.json({ ok: one("SELECT 1 n").n === 1 }),
);
app.use("/api", auth);
app.use("/api/billing", protect, billing);
app.use("/api/sites", protect, sites);
app.use("/api", (_req, res) =>
  res.status(404).json({ error: "Endpoint not found." }),
);
const dist = fileURLToPath(new URL("../dist/", import.meta.url));
app.use(express.static(dist));
app.get("/", (_req, res) => res.sendFile(path.join(dist, "index.html")));
app.use((err, _req, res, _next) => {
  const code = err.status || 500;
  if (code >= 500) console.error("Request failed:", err.name, err.code || "");
  res.status(code).json({
    error: code >= 500 ? "Service unavailable. Please try again." : err.message,
  });
});
if (import.meta.url === pathToFileURL(process.argv[1]).href)
  app.listen(
    Number(process.env.PORT || 3000),
    process.env.HOST || "127.0.0.1",
    (err) => {
      if (err) throw err;
      console.log("FlowPilot listening at " + origin);
    },
  );
