import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "screeps-engine-test-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const run = (ticks, entry) =>
  spawnSync(
    process.execPath,
    ["--no-node-snapshot", "devtools/cli.cjs", "test", String(ticks), entry],
    {
      encoding: "utf8",
      env: { ...process.env, SCREEPS_NW_PATH: join(dir, "no-client.nw") },
      timeout: 45000,
    },
  );

test("each run starts with fresh Memory and needs no client", () => {
  for (const n of [10, 1]) {
    const result = run(n, "devtools/example.ts");
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes('Final Memory: {"runs":' + n + "}"));
  }
});

test("a bot error fails the run with its original TypeScript line", () => {
  const entry = join(dir, "broken.ts");
  writeFileSync(
    entry,
    'export function loop() {\n  if (Game.time === 7) throw Error("test failure");\n}\n',
  );
  const result = run(10, entry);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Tick 7 .*test failure/);
  assert.match(result.stderr, /broken\.ts:2:/);
});
