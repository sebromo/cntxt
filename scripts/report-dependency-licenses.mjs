import { readFile } from "node:fs/promises";

const lock = JSON.parse(await readFile(new URL("../package-lock.json", import.meta.url), "utf8"));
const packages = Object.entries(lock.packages).filter(
  ([path, entry]) => path.startsWith("node_modules/") && entry.version && !entry.link
);
const licenseCounts = new Map();
const missingLicenses = [];

for (const [path, entry] of packages) {
  const declared = entry.license ?? entry.licenses;
  if (!declared) {
    missingLicenses.push(`${path.slice("node_modules/".length)}@${entry.version}`);
    continue;
  }
  const declarations = Array.isArray(declared) ? declared : [declared];
  for (const declaration of declarations) {
    const license = typeof declaration === "string" ? declaration : (declaration.type ?? declaration.name ?? "Unknown");
    licenseCounts.set(license, (licenseCounts.get(license) ?? 0) + 1);
  }
}

console.log(`Locked third-party packages: ${packages.length}`);
console.log("Declared licenses:");
for (const [license, count] of [...licenseCounts].sort(([left], [right]) => left.localeCompare(right))) {
  console.log(`  ${license}: ${count}`);
}
console.log(`Packages without license metadata: ${missingLicenses.length}`);
for (const packageName of missingLicenses) console.log(`  ${packageName}`);
