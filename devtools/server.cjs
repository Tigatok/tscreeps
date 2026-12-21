const http = require("node:http");
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const { fork } = require("node:child_process");
const { dirname, join, relative } = require("node:path");

const actions = new Set([
  "/play",
  "/pause",
  "/step",
  "/ten",
  "/reset",
  "/faster",
  "/slower",
]);

exports.serve = function serve({ entry, nw, port }) {
  const host = "127.0.0.1:" + port;
  const proxyPort = port + 1;
  const gamePort = port + 2;
  const page = fs.readFileSync(join(__dirname, "index.html"));
  let game, proxy, watcher, debounce, snapshot;
  let closing = false,
    resetting = false,
    webReady = false,
    webError = "";

  function startGame() {
    const generation = randomUUID();
    const playURL =
      "http://127.0.0.1:" +
      proxyPort +
      "/(http://127.0.0.1:" +
      gamePort +
      ")/play/" +
      generation;
    snapshot = {
      generation,
      playURL,
      ready: false,
      logs: [],
      file: relative(process.cwd(), entry),
    };
    game = fork(
      join(__dirname, "engine.cjs"),
      [entry, String(gamePort), generation],
      { execArgv: ["--no-node-snapshot"] },
    );
    game.on("message", ({ logs, ...info }) => {
      Object.assign(snapshot, info);
      for (const line of logs || []) snapshot.logs.push([info.last, line]);
      snapshot.logs = snapshot.logs.slice(-50);
    });
    game.once("exit", () => {
      if (closing) return;
      if (resetting) {
        resetting = false;
        startGame();
        return;
      }
      snapshot.ready = snapshot.running = false;
      snapshot.error = "Engine stopped. Check the terminal, then reset.";
    });
  }

  function command(action) {
    if (resetting || closing) return;
    if (action === "reset") {
      if (game.exitCode !== null || game.signalCode !== null)
        return startGame();
      resetting = true;
      snapshot.ready = false;
      game.kill();
    } else if (snapshot.ready && game.connected) game.send(action);
  }

  function startProxy() {
    proxy = fork(
      join(
        __dirname,
        "node_modules/screepers-steamless-client/dist/clientApp.js",
      ),
      ["--package", nw, "--host", "127.0.0.1", "--port", String(proxyPort)],
      { silent: true },
    );
    proxy.stdout.on("data", (chunk) => {
      process.stdout.write(chunk);
      if (chunk.toString().includes("Ready")) webReady = true;
    });
    proxy.stderr.pipe(process.stderr);
    proxy.once("exit", () => {
      if (closing) return;
      webError =
        "Client proxy stopped. Check the terminal and the connection for its version check, then restart.";
      webReady = false;
      command("pause");
    });
  }

  const dashboard = http.createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    if (req.headers.host !== host) return res.writeHead(403).end();
    if (req.method === "GET" && req.url === "/") {
      return res
        .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
        .end(page);
    }
    if (req.method === "GET" && req.url === "/state") {
      res.setHeader("Content-Type", "application/json");
      return res.end(
        JSON.stringify({
          ...snapshot,
          webReady,
          error: webError || snapshot.error,
        }),
      );
    }
    if (req.method === "POST" && actions.has(req.url)) {
      if (
        req.headers.origin !== "http://" + host ||
        req.headers["x-local-run"] !== "1"
      ) {
        return res.writeHead(403).end();
      }
      command(req.url.slice(1));
      return res.writeHead(204).end();
    }
    res.writeHead(404).end();
  });

  dashboard.on("error", (err) => {
    console.error(
      err.message +
        ". Set SCREEPS_DEV_PORT to use another group of three ports.",
    );
    process.exitCode = 1;
  });
  dashboard.listen(port, "127.0.0.1", () => {
    console.log("Screeps & DevTools  http://" + host + "\nWatching " + entry);
    watcher = fs.watch(
      dirname(entry),
      { recursive: true },
      (_event, filename) => {
        if (
          filename &&
          (!/\.(?:[cm]?[jt]sx?|json)$/.test(filename) ||
            filename.endsWith(".d.ts"))
        )
          return;
        clearTimeout(debounce);
        debounce = setTimeout(() => command("reload"), 150);
      },
    );
    startProxy();
    startGame();
  });

  function close() {
    if (closing) return;
    closing = true;
    watcher?.close();
    clearTimeout(debounce);
    game?.kill();
    proxy?.kill();
    dashboard.close();
    dashboard.closeAllConnections();
  }
  process.on("SIGINT", close);
  process.on("SIGTERM", close);
};
