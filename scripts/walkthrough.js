// Run against a local assessment instance. This creates an ordinary Pro test account.
import { chromium } from "playwright";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";
const record = process.argv.includes("--record"),
  base = process.env.APP_ORIGIN || "http://localhost:3000";
if (!["localhost", "127.0.0.1"].includes(new URL(base).hostname))
  throw Error("Use a local instance for the walkthrough.");
const out = path.resolve("test-results");
mkdirSync(out, { recursive: true });
const executablePath =
  process.env.CHROME_PATH ||
  ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(
    existsSync,
  );
const browser = await chromium.launch({ executablePath });
const ctx = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  ...(record
    ? { recordVideo: { dir: out, size: { width: 1280, height: 800 } } }
    : {}),
});
const page = await ctx.newPage(),
  start = Date.now(),
  segments = [],
  errors = [];
page.on("pageerror", (e) => errors.push(e.message));
async function chapter(text, seconds) {
  if (!record) return;
  segments.push({ offset: (Date.now() - start) / 1000, text });
  await page.waitForTimeout(seconds * 1000);
}
const email = "walkthrough-" + Date.now() + "@flowpilot.test",
  password = randomBytes(15).toString("hex");
try {
  await page.goto(base);
  await page.getByRole("heading", { name: /website needs next/ }).waitFor();
  await chapter(
    "FlowPilot monitors public websites and turns measured audit findings into actionable improvements. This homepage shows a saved snapshot of an actual six page audit of IANA.",
    12,
  );
  await page.getByRole("link", { name: "Create your workspace" }).click();
  await page.getByLabel("Full name").fill("Demo workspace");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await chapter(
    "I am creating a fresh account. Registration creates a free workspace. Passwords are hashed, and the browser uses revocable sessions with short lived access tokens and rotating refresh tokens.",
    14,
  );
  await page.getByRole("button", { name: "Create your workspace" }).click();
  await page.getByRole("heading", { name: "Workspace overview" }).waitFor();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("heading", { name: "Workspace overview" }).waitFor();
  await chapter(
    "After signing in, my dashboard is empty. Health scores appear only after the worker finishes an audit. I can monitor one website daily on Free.",
    12,
  );
  await page.getByRole("link", { name: "Plans & billing" }).click();
  await page.getByRole("button", { name: "Select Pro" }).click();
  await page.getByRole("heading", { name: "Pro checkout" }).waitFor();
  await chapter(
    "Pro includes ten monitored websites, hourly scheduling, and recommendations. This demonstration uses the explicitly labelled mock payment gateway. The backend also includes a Stripe test mode integration.",
    14,
  );
  await page.getByRole("button", { name: "Pay in test mode" }).click();
  await page.getByText(/Current plan · Pro/).waitFor();
  await chapter(
    "The signed payment callback synchronizes my plan. Billing history records the event. Limits are checked again on the server when a website or schedule changes.",
    12,
  );
  await page.getByRole("link", { name: "Websites", exact: true }).click();
  await page.getByRole("button", { name: "Add website", exact: true }).click();
  await page.getByLabel("Website name").fill("IANA");
  await page.getByLabel("Public URL").fill("https://www.iana.org/");
  await page.getByLabel("Audit interval").fill("60");
  await chapter(
    "I am adding the public IANA website on an hourly schedule. Before saving, the backend resolves its address and makes a bounded request to confirm it serves HTML.",
    14,
  );
  await page.getByRole("button", { name: "Save website" }).click();
  await page.getByRole("link", { name: /IANA www.iana.org/ }).click();
  await page.getByRole("heading", { name: "Run history" }).waitFor();
  await chapter(
    "A separate worker claims the scheduled run. It checks robots rules, reads the homepage and samples internal pages. A durable run key and a renewable lease protect against duplicate reports after a crash.",
    16,
  );
  await page
    .getByRole("heading", { name: "AI recommendations" })
    .waitFor({ timeout: 90000 });
  await page.getByText("MiniLM · local").waitFor({ timeout: 90000 });
  await page
    .getByRole("heading", { name: /Audit report #/ })
    .scrollIntoViewIfNeeded();
  await chapter(
    "The report shows the measured page count, overall score, and categories for performance, SEO, accessibility, and content. Each finding points back to the affected page.",
    13,
  );
  await page
    .getByRole("heading", { name: "AI recommendations" })
    .scrollIntoViewIfNeeded();
  await chapter(
    "A free MiniLM model runs locally. It embeds the structured findings and ranks a library of specific remediation actions. The page evidence remains available below. Recommendation processing has independent retries, so a model failure preserves the audit.",
    18,
  );
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await page.getByRole("link", { name: /IANA www.iana.org/ }).waitFor();
  if (record) {
    await page.screenshot({ path: "docs/workspace.png" });
    await chapter(
      "The overview now reflects the completed audit. The next scheduled run will use the same persistent queue and record a new history entry.",
      11,
    );
  }
  for (const width of [320, 375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    if (
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      )
    )
      throw Error("Horizontal overflow at " + width);
  }
  await page.getByRole("link", { name: /IANA www.iana.org/ }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Website name").fill("IANA monitoring");
  await page.getByRole("button", { name: "Save website" }).click();
  await page.getByRole("heading", { name: "IANA monitoring" }).waitFor();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await page.getByRole("button", { name: "Resume" }).waitFor();
  await page.getByRole("button", { name: "Resume" }).click();
  await page.getByRole("button", { name: "Pause", exact: true }).waitFor();
  await page.goto(base + "/#admin");
  await page.getByText("Page unavailable for this account.").waitFor();
  if (errors.length) throw Error(errors.join("\n"));
  console.log("Browser journey passed; checked five viewport widths.");
} finally {
  await ctx.close();
  await browser.close();
  if (record)
    writeFileSync(
      path.join(out, "chapters.json"),
      JSON.stringify({ file: await page.video().path(), segments }, null, 2),
    );
}
