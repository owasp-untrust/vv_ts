import { spawnSync } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const artifactDir = resolve(root, "../mandate/.artifacts");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
function run(cwd, args) {
  const result = spawnSync(npm, args, { cwd, stdio: "inherit", shell: process.platform === "win32" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run(root, ["run", "build"]);
runNode(["scripts/bump-vv-version.mjs"]);
await mkdir(artifactDir, { recursive: true });
run(root, ["pack", "--workspace", "@untrust/vv", "--ignore-scripts", "--cache", resolve(root, ".npm-cache"), "--pack-destination", artifactDir]);
const manifest = JSON.parse(await readFile(resolve(root, "packages/vv/package.json"), "utf8"));
console.log(`Created @untrust/vv ${manifest.version} at ${resolve(artifactDir, `untrust-vv-${manifest.version}.tgz`)}`);

function runNode(args) {
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
