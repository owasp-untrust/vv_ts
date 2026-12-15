import { spawnSync } from "node:child_process";
import { readdir, mkdir, mkdtemp, rm, rename, lstat, symlink } from "node:fs/promises";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

const vvRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const consumerRoot = resolve(process.argv[2]);
const artifacts = resolve(vvRoot, "../mandate/.artifacts");
const entries = await readdir(artifacts);
const candidates = entries.map(name => {
  const match = /^untrust-vv-(\d+)\.(\d+)\.(\d+)\.tgz$/.exec(name);
  return match ? { name, version: match.slice(1, 4).map(Number) } : undefined;
}).filter(Boolean).sort((a, b) => {
  for (let i = 0; i < 3; i++) if (a.version[i] !== b.version[i]) return b.version[i] - a.version[i];
  return 0;
});
if (candidates.length === 0) throw new Error(`No packed VV version found in ${artifacts}; run the explicit VV pack command first.`);
const selected = candidates[0];
const finalTarball = resolve(artifacts, selected.name);
const staging = await mkdtemp(join(vvRoot, ".vv-install-"));
try {
  const extract = spawnSync("tar", ["-xzf", finalTarball, "-C", staging], { stdio: "inherit" });
  if (extract.status !== 0) process.exit(extract.status ?? 1);
  const sharedPackage = resolve(vvRoot, ".artifacts/installed-vv");
  await rm(sharedPackage, { recursive: true, force: true });
  await rename(join(staging, "package"), sharedPackage);
  const dependentPackages = [
    resolve(vvRoot, "../mandate/node_modules/@untrust/vv"),
    resolve(vvRoot, "../codaigram/node_modules/@untrust/vv"),
    resolve(vvRoot, "../codaigram/shared/node_modules/@untrust/vv"),
    resolve(vvRoot, "../codaigram/codAIgram-bridge/node_modules/@untrust/vv"),
    resolve(vvRoot, "../codaigram/bridge-protocol/node_modules/@untrust/vv")
  ];
  for (const packageDir of dependentPackages) {
    await mkdir(dirname(packageDir), { recursive: true });
    try {
      const stat = await lstat(packageDir);
      if (stat.isSymbolicLink()) await rm(packageDir);
      else await rm(packageDir, { recursive: true, force: true });
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
    await symlink(sharedPackage, packageDir, process.platform === "win32" ? "junction" : "dir");
  }
} finally {
  await rm(staging, { recursive: true, force: true });
}
console.log(`Installed @untrust/vv ${selected.version.join(".")} once for Mandate, codAIgram, bridge-protocol, and bridge.`);
