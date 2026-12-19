import { execFileSync } from "node:child_process";
import { mkdir, rm, readFile } from "node:fs/promises";
const { name, version } = JSON.parse(await readFile("package.json", "utf8"));
await mkdir("artifacts", { recursive: true });
const file = `${name}-${version}.zip`;
await rm(`artifacts/${file}`, { force: true });
execFileSync("/usr/bin/zip", ["-qr", `../artifacts/${file}`, "."], {
  cwd: "dist",
});
console.log(`artifacts/${file}`);
