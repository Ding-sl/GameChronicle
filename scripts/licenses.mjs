// Gathers the licences of everything the installer contains into
// THIRD-PARTY-LICENSES.txt: npm packages of the page, Rust crates of the executable, and
// the code transcribed into this repository (third-party/).
//
// Usage: npm run licenses

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const OUTPUT = "THIRD-PARTY-LICENSES.txt";
const TARGET = "x86_64-pc-windows-msvc";
const LICENSE_FILE = /^(licen[cs]e|copying|copyright|notice|unlicense)/i;
const METADATA_MAX_BYTES = 64 * 1024 * 1024;
const RULE = "=".repeat(80);

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

/** Licence texts at the root of a package, as one block. */
function licenseText(folder) {
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && LICENSE_FILE.test(entry.name))
    .map((entry) => readFileSync(join(folder, entry.name), "utf8").replace(/\r\n/g, "\n").trim())
    .join("\n\n");
}

function npmPackages() {
  const packages = new Map();
  const visit = (name) => {
    if (packages.has(name)) return;
    const folder = join("node_modules", name);
    const { version, license, dependencies = {} } = readJson(join(folder, "package.json"));
    packages.set(name, { name, version, license, url: `https://www.npmjs.com/package/${name}`, text: licenseText(folder) });
    Object.keys(dependencies).forEach(visit);
  };
  Object.keys(readJson("package.json").dependencies).forEach(visit);
  return [...packages.values()];
}

/** Crates linked into the executable: build scripts' and tests' own dependencies are left out. */
function rustPackages() {
  const output = execFileSync(
    "cargo",
    ["metadata", "--format-version", "1", "--locked", "--filter-platform", TARGET, "--manifest-path", "src-tauri/Cargo.toml"],
    { encoding: "utf8", maxBuffer: METADATA_MAX_BYTES },
  );
  const { packages, resolve } = JSON.parse(output);
  const nodes = new Map(resolve.nodes.map((node) => [node.id, node]));
  const linked = new Set();
  const visit = (id) => {
    if (linked.has(id)) return;
    linked.add(id);
    for (const dependency of nodes.get(id).deps) {
      if (dependency.dep_kinds.some(({ kind }) => kind === null)) visit(dependency.pkg);
    }
  };
  visit(resolve.root);
  linked.delete(resolve.root);
  return packages
    .filter(({ id }) => linked.has(id))
    .map(({ name, version, license, repository, manifest_path }) => ({
      name,
      version,
      license,
      url: repository ?? `https://crates.io/crates/${name}`,
      text: licenseText(dirname(manifest_path)),
    }));
}

function transcribedCode() {
  return readdirSync("third-party")
    .filter((file) => file.endsWith(".txt"))
    .map((file) => `${file.replace(".txt", "")}\n\n${readFileSync(join("third-party", file), "utf8").trim()}`);
}

const byName = (a, b) => a.name.localeCompare(b.name, "en");
const describe = ({ name, version, license, url }) => `${name} ${version} (${license ?? "no licence stated"}) ${url}`;

if (!existsSync("node_modules")) {
  console.error("licenses: run npm ci first.");
  process.exit(1);
}

const packages = [...npmPackages(), ...rustPackages()].sort(byName);
const groups = new Map();
for (const entry of packages) groups.set(entry.text, [...(groups.get(entry.text) ?? []), entry]);

const sections = [...groups].map(([text, entries]) =>
  [...entries.map(describe), "", text || "The package holds no licence text."].join("\n"),
);

writeFileSync(
  OUTPUT,
  [
    "Game Chronicle contains the following third-party code. Its own licence is in LICENSE.txt.",
    ...sections,
    ...transcribedCode(),
  ].join(`\n\n${RULE}\n\n`) + "\n",
);

const bare = packages.filter(({ text }) => !text).map(({ name }) => name);
console.log(`licenses: ${packages.length} packages written to ${OUTPUT}.`);
if (bare.length > 0) console.log(`Without a licence text: ${bare.join(", ")}.`);
