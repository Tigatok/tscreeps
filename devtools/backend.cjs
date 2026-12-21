const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const express = require("express");
// Mount the official game API and socket services on this engine's own storage.
// This session has a single locally generated player, no account or Steam sign-in.
exports.serveGame = async function ({
  engine,
  bot,
  room,
  dir,
  port,
  sessionId,
}) {
  const host = "127.0.0.1:" + port;
  const base = "http://" + host;
  const { db } = engine.common.storage;
  process.env.ASSET_DIR = path.join(dir, "assets");
  fs.mkdirSync(path.join(process.env.ASSET_DIR, "map", "zoom2"), {
    recursive: true,
  });
  require("@screeps/backend");
  const backend = engine.config.backend;
  const auth = require("@screeps/backend/lib/game/api/auth");
  const authlib = require("@screeps/backend/lib/authlib");
  const app = express();
  app.use((req, res, next) => {
    if (req.headers.host !== host) return res.sendStatus(403);
    res.set("Cache-Control", "no-store");
    next();
  });
  app.use(
    express.json({ limit: "6mb" }),
    express.urlencoded({ extended: true, limit: "6mb" }),
  );
  app.use("/assets", express.static(process.env.ASSET_DIR));
  app.get("/play/" + sessionId, async (req, res, next) => {
    try {
      const session = await authlib.genToken(bot.id);
      res.set("Referrer-Policy", "no-referrer");
      res.type("html")
        .send(`<!doctype html><title>Opening local room</title><script>
        localStorage.backendDomain = '${base}'
        localStorage.auth = JSON.stringify(${JSON.stringify(session)})
        location.replace('/(${base})/#!/room/${room}')
      </script>`);
    } catch (e) {
      next(e);
    }
  });
  auth.setup(app, false);
  app.use(
    "/api/auth",
    (req, res, next) => (req.path === "/me" ? next() : res.sendStatus(404)),
    auth.router,
  );
  app.use("/api/user", require("@screeps/backend/lib/game/api/user"));
  app.use("/api/game", require("@screeps/backend/lib/game/api/game"));
  app.use("/api", backend.router);
  const server = http.createServer(app);
  require("@screeps/backend/lib/game/socket/server")(server, 14);
  const { updateRoomImageAssets } = require("@screeps/backend/lib/cli/map");
  for (const { _id } of await db.rooms.find({}))
    await updateRoomImageAssets(_id);
  await new Promise((resolve, reject) =>
    server.once("error", reject).listen(port, "127.0.0.1", resolve),
  );
};
