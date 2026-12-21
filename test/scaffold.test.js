import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const work = mkdtempSync(join(tmpdir(), "screeps-scaffold-"));
after(() => rmSync(work, { recursive: true, force: true }));

// Exercise the actual npm payload. Running index.js from a checkout can mask
// missing files and accidentally pick up the developer's native dependencies.
const [pack] = JSON.parse(
  execFileSync("npm", [
    "pack",
    "--json",
    "--ignore-scripts",
    "--pack-destination",
    work,
  ]),
);
execFileSync("tar", ["-xzf", pack.filename], { cwd: work });
const create = (...args) =>
  spawnSync(process.execPath, ["package/index.js", ...args], {
    cwd: work,
    encoding: "utf8",
  });
const read = (file) => readFileSync(join(work, file), "utf8");
const standard = create("normal");
const local = create("local", "--devtools");

test("pack contains no game assets, installed modules or live config", () => {
  for (const { path } of pack.files) {
    assert.doesNotMatch(
      path,
      /(^|\/)(node_modules|\.env|\.screeps\.json|db\.json|.*\.nw)(\/|$)/,
    );
  }
});

test("default bot retains the normal scripts and excludes DevTools", () => {
  assert.equal(standard.status, 0, standard.stderr);
  const pkg = JSON.parse(read("normal/package.json"));
  assert.equal(pkg.name, "normal");
  assert.ok(pkg.scripts["watch:local"]);
  assert.ok(pkg.scripts["push:ptr"]);
  assert.equal(pkg.scripts.dev, undefined);
  assert.ok(!existsSync(join(work, "normal/devtools")));
  assert.equal(
    read("normal/src/main.ts"),
    read("package/template/src/main.ts"),
  );
});

test("local bot keeps deployment separate, ships a locked engine and starts without an upload", () => {
  assert.equal(local.status, 0, local.stderr);
  const pkg = JSON.parse(read("local/package.json"));
  const base = JSON.parse(read("normal/package.json"));
  assert.deepEqual(pkg.devDependencies, base.devDependencies);
  for (const [name, command] of Object.entries(base.scripts))
    assert.equal(pkg.scripts[name], command);
  for (const name of ["dev", "dev:setup", "test:game"]) {
    assert.ok(pkg.scripts[name]);
    assert.doesNotMatch(pkg.scripts[name], /upload|builder|push/);
  }
  assert.equal(read("local/src/main.ts"), read("package/devtools/example.ts"));
  assert.match(
    read("local/devtools/npm-shrinkwrap.json"),
    /screeps-server-mockup/,
  );
  assert.match(read("local/.gitignore"), /^node_modules\//m);
  assert.match(read("local/.gitignore"), /^\.screeps\.json$/m);
  assert.match(read("local/server/.gitignore"), /^\.env$/m);
  const missing = spawnSync(process.execPath, ["devtools/cli.cjs", "serve"], {
    cwd: join(work, "local"),
    encoding: "utf8",
  });
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /dev:setup/);
});

test("opt-in refuses to replace an existing bot", () => {
  const before = read("normal/src/main.ts");
  const again = create("--devtools", "normal");
  assert.notEqual(again.status, 0);
  assert.match(again.stderr, /empty directory/);
  assert.equal(read("normal/src/main.ts"), before);
});
