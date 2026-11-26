import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const manifestPath = fileURLToPath(new URL("../packages/vv/package.json", import.meta.url));
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(manifest.version);
if (!match) throw new Error(`Cannot automatically bump non-stable VV version: ${manifest.version}`);

const next = `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
manifest.version = next;
await writeFile(manifestPath, `${JSON.stringify(manifest)}\n`);
console.log(`@untrust/vv version advanced: ${match[0]} -> ${next}`);
