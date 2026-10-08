import { execFileSync } from "node:child_process";
import { mkdirSync, renameSync } from "node:fs";
mkdirSync("public/cli", { recursive: true });
const packed = JSON.parse(
  execFileSync(
    "npm",
    ["pack", "--json", "--pack-destination", "../public/cli"],
    { cwd: "cli", encoding: "utf8" },
  ),
);
const result = Array.isArray(packed) ? packed[0] : Object.values(packed)[0];
renameSync(`public/cli/${result.filename}`, "public/cli/posthook-1.0.0.tgz");
