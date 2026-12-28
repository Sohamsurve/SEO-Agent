import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { dir } from "../server/db.js";
if (
  (process.env.AI_PROVIDER || "local") === "local" &&
  !existsSync(path.join(dir, "models/Xenova/all-MiniLM-L6-v2/revision.txt"))
) {
  const result = spawnSync(process.execPath, ["scripts/model.js"], {
    stdio: "inherit",
  });
  if (result.status !== 0) process.exit(1);
}
if (process.argv.includes("--dev") || !existsSync("dist/index.html")) {
  const r = spawnSync("npm", ["run", "build"], { stdio: "inherit" });
  if (r.status !== 0) process.exit(1);
}
const children = ["server/app.js", "server/worker.js"].map((file) =>
  spawn(process.execPath, [file], { stdio: "inherit" }),
);
let ending = false;
function stop(code) {
  if (ending) return;
  ending = true;
  for (const child of children) child.kill();
  process.exitCode = code;
}
children.forEach((c) => c.on("exit", (code) => stop(code ?? 1)));
process.on("SIGTERM", () => stop(0));
process.on("SIGINT", () => stop(0));
