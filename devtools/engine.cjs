// Private, disposable world. Never points at a player's Steam save or the MMO.
const fs = require("node:fs");
const path = require("node:path");
const { randomInt } = require("node:crypto");
const { SourceMap } = require("node:module");
const { buildSync } = require("esbuild");
delete process.env.STORAGE_HOST;
const { ScreepsServer } = require("screeps-server-mockup");
const dir = fs.mkdtempSync(
  path.join(require("node:os").tmpdir(), "screeps-live-"),
);
const engine = new ScreepsServer({
  path: dir,
  logdir: path.join(dir, "logs"),
  modfile: path.join(dir, "mods.json"),
  port: randomInt(49152, 65536),
});
const room = "W0N1";
let entry,
  buildFailed = false;
const { db, pubsub, env } = engine.common.storage;
const send = (data) => {
  if (process.connected) process.send(data);
};
let bot,
  map,
  current,
  timer,
  stepping = false,
  running = false,
  pending = 0,
  updating = false;
let delay = 700,
  last = 0,
  error = "",
  revision = 0,
  closed = false;

function stop(reason) {
  if (closed) return;
  closed = true;
  if (reason) console.error(reason.message || reason);
  engine.stop();
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(reason ? 1 : 0);
}
engine.on("error", stop);
for (const signal of ["SIGINT", "SIGTERM", "disconnect"])
  process.prependOnceListener(signal, () => stop());

function build() {
  buildFailed = true;
  const { outputFiles } = buildSync({
    entryPoints: [entry],
    bundle: true,
    platform: "node",
    target: "node10",
    format: "cjs",
    outfile: "main.js",
    write: false,
    sourcemap: "external",
    logLevel: "silent",
  });
  map = new SourceMap(
    JSON.parse(outputFiles.find((f) => f.path.endsWith(".map")).text),
  );
  buildFailed = false;
  return outputFiles.find((f) => f.path.endsWith(".js")).text;
}
function trace(stack) {
  return String(stack).replace(/\bmain:(\d+):(\d+)/g, (match, line, col) => {
    const p = map.findEntry(line - 1, col - 1);
    return p.originalSource
      ? p.originalSource +
          ":" +
          (p.originalLine + 1) +
          ":" +
          (p.originalColumn + 1)
      : match;
  });
}
function state(extra = {}) {
  send({ last, running, pending, delay, error, revision, ...extra });
}
async function reload() {
  const main = build();
  const query = { user: bot.id, branch: "default" };
  const code = await db["users.code"].findOne(query);
  await db["users.code"].update(query, {
    $set: { modules: { main }, timestamp: Date.now() },
  });
  await db.users.update({ _id: bot.id }, { $set: { active: 10000 } });
  await env.del("scrScriptCachedData:" + bot.id);
  await pubsub.publish(
    "user:" + bot.id + "/code",
    JSON.stringify({ id: code._id }),
  );
  revision++;
  error = "";
}
function schedule(ms = 0) {
  clearTimeout(timer);
  if (!stepping && (updating || running || pending))
    timer = setTimeout(advance, ms);
}
async function tick() {
  current = { logs: [] };
  const timeout = setTimeout(() => stop("Tick timed out."), 30000);
  try {
    await engine.tick();
    if (Number(await engine.world.gameTime) !== last + 2)
      throw Error("Clock mismatch after tick " + (last + 1));
    last++;
  } finally {
    clearTimeout(timeout);
  }
}

async function advance() {
  stepping = true;
  try {
    if (updating) {
      updating = false;
      await reload();
      state();
    }
    if (running || pending) {
      if (pending) pending--;
      await tick();
      if (current.error) {
        error = current.error;
        running = false;
        pending = 0;
      }
      state({
        logs: current.logs,
        memory: String(await bot.memory).slice(0, 32768),
      });
    }
  } catch (err) {
    running = false;
    pending = 0;
    error = err.message || String(err);
    state();
  } finally {
    stepping = false;
    schedule(pending || updating ? 0 : delay);
  }
}
async function init(live) {
  await engine.world.stubWorld();
  let main;
  try {
    main = build();
    revision++;
  } catch (err) {
    if (!live) throw err;
    error = err.message;
    main = "module.exports.loop = () => {}";
  }
  bot = await engine.world.addBot({
    username: "Local",
    room,
    x: 24,
    y: 18,
    modules: { main },
  });
  await db.users.update(
    { _id: bot.id },
    {
      $set: {
        usernameLower: "local",
        email: "player@local.invalid",
        registeredDate: new Date(),
        badge: {
          type: 3,
          color1: "#182c35",
          color2: "#5ef6c7",
          color3: "#65d3ef",
          flip: false,
          param: 0,
        },
      },
    },
  );
  await engine.driver.activateRoom(room);
  await engine.start();
  // The harness console event drops exceptions. Subscribe to raw messages.
  pubsub.subscribe("user:" + bot.id + "/console", (raw) => {
    if (!current) return;
    const event = JSON.parse(raw);
    if (event.error) current.error = trace(event.error).slice(0, 8192);
    if (event.messages?.log)
      current.logs.push(
        ...event.messages.log.slice(0, 30).map((s) => String(s).slice(0, 1500)),
      );
  });
}

async function start(port, sessionId) {
  await init(true);
  await require("./backend.cjs").serveGame({
    engine,
    bot,
    room,
    dir,
    port,
    sessionId,
  });
  process.on("message", (action) => {
    if (action === "reload") updating = true;
    // A broken edit must not silently run the previous build.
    if (buildFailed && ["play", "step", "ten"].includes(action))
      updating = true;
    if (action === "pause") {
      running = false;
      pending = 0;
    }
    if (action === "play") {
      running = true;
      pending = 0;
      error = "";
    }
    if (action === "step" || action === "ten") {
      running = false;
      pending += action === "step" ? 1 : 10;
      error = "";
    }
    if (action === "faster") delay = 250;
    if (action === "slower") delay = 700;
    state();
    schedule();
  });
  running = !error;
  state({ ready: true });
  schedule();
}

// Background worker and smoke tests intentionally use the same bot and world.
if (require.main === module) {
  entry = process.argv[2];
  start(Number(process.argv[3]), process.argv[4]).catch(stop);
}

exports.test = async function test(file, count) {
  entry = file;
  try {
    await init(false);
    for (let i = 0; i < count; i++) {
      await tick();
      for (const line of current.logs) console.log("[" + last + "]", line);
      if (current.error) throw Error("Tick " + last + " " + current.error);
    }
    console.log(
      "Completed " + count + " ticks. Final Memory:",
      String(await bot.memory).slice(0, 32768),
    );
    stop();
  } catch (err) {
    stop(err);
  }
};
