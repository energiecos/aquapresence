// List the third-party components shipped by the application, for vulnerability scanners.
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const { version } = read("apps/api/package.json");
const bom = JSON.parse(
  execSync(
    "pnpm sbom --sbom-format cyclonedx --sbom-spec-version 1.6 --sbom-type application --prod",
    {
      encoding: "utf8",
      maxBuffer: 2 ** 26,
    },
  ),
);
const root = bom.metadata.component;
const before = root["bom-ref"];
const after = `pkg:npm/aquapresence@${version}`;
Object.assign(root, { version, purl: after, "bom-ref": after });
for (const d of bom.dependencies ?? []) if (d.ref === before) d.ref = after;

const listed = new Set(bom.components.map((c) => (c.group ? c.group + "/" : "") + c.name));
for (const app of ["apps/api", "apps/web", "packages/shared"])
  for (const [name, range] of Object.entries(read(app + "/package.json").dependencies ?? {}))
    assert.ok(range.startsWith("workspace:") || listed.has(name), "Composant absent : " + name);
writeFileSync("docs/SBOM.cdx.json", JSON.stringify(bom, null, 1) + "\n");
console.log(`docs/SBOM.cdx.json ${version} : ${bom.components.length} composants`);
