import path from "node:path";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { dir } from "../server/db.js";
const repo = "Xenova/all-MiniLM-L6-v2";
const modelDir = path.join(dir, "models", repo);
await mkdir(path.join(modelDir, "onnx"), { recursive: true });
const sha = "751bff37182d3f1213fa05d7196b954e230abad9";
for (const file of [
  "config.json",
  "tokenizer.json",
  "tokenizer_config.json",
  "special_tokens_map.json",
  "onnx/model_quantized.onnx",
]) {
  const r = await fetch(
    "https://huggingface.co/" + repo + "/resolve/" + sha + "/" + file,
  );
  if (!r.ok) throw Error("Model download failed: " + file + " " + r.status);
  const target = path.join(modelDir, file);
  await writeFile(target + ".part", Buffer.from(await r.arrayBuffer()));
  await rename(target + ".part", target);
}
await writeFile(path.join(modelDir, "revision.txt"), sha + "\n");
console.log("Local recommendation model ready:", sha);
