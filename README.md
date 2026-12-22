# TScreeps

Write a TypeScript bot for [Screeps World](https://screeps.com/), run it on your own machine and see each tick in a browser. One command starts the code watcher, a local XXScreeps game server and a dashboard. No Docker, Steam account or game credentials required.

![The TScreeps dashboard shows how the TypeScript bot, esbuild, XXScreeps, room client and world storage connect.](docs/screenshots/dashboard.jpg)

> [!IMPORTANT]
> **This project has evolved into TScreeps.**
>
> Version 1.0 introduces a local-first development environment
> for Screeps, including a CLI, integrated game server,
> browser dashboard, hot reloading and automated testing.
>
> Looking for the original lightweight TypeScript starter
> with MMO and private server deployment support?
>
> - [Original starter (0.x)](https://github.com/Tigatok/create-screeps-ts-starter/tree/legacy/0.x)
> - [Last original release (v0.2.6)](https://github.com/Tigatok/create-screeps-ts-starter/tree/starter-v0.2.6)
>
> Existing projects can continue using the original starter.

## Start a bot

Use **Node.js 24** with npm 11 and pnpm 10. If you use nvm, run `nvm install 24` first.

```sh
pnpm dlx github:Tigatok/create-screeps-ts-starter#main my-bot
cd my-bot
pnpm dev
```

Choose an empty directory. The generator installs dependencies and saves the CLI in `tscreeps-cli.tgz`. Keep the archive in your project so teammates can install it too. The command above uses this GitHub branch while TScreeps is in preview. There is no npm release yet.

Add `--agents` to the first command for a short [AGENTS.md](bot/AGENTS.md) with local test commands, or `--no-install` to skip installation. If pnpm warns that it skipped esbuild's build script, try `pnpm check`. Platforms with the matching prebuilt binary can build without enabling scripts.

The dashboard opens while the game starts. You can also visit [localhost:43140](http://localhost:43140/) or [127.0.0.1:43140](http://127.0.0.1:43140/). The first run downloads the engine and browser client, then prepares the native sandbox. Python 3 and a C++ toolchain may be needed if a prebuilt binary is unavailable. Subsequent runs reuse the runtime in `.tscreeps/`.

## See your first edit in the room

Open **Room** and click the ring in the middle of W1N1 to inspect **Spawn1**. The starter bot draws the ring and tick label. Change `color` in [src/main.ts](src/main.ts) and save. The next tick refreshes the sandbox and the following tick runs your edit. The world and Memory survive the rebuild.

![Room W1N1 paused at bot tick 64 with Spawn1 selected, its properties on the right and the bot's ring and tick label visible.](docs/screenshots/room.jpg)

### Debug one tick at a time

Press **Pause**, then **Step** to advance one tick. The starter bot logs a message every ten ticks, so press **+10** and look for a new line in **Console**. Open **Memory** to see the updated `runs` counter.

![The bot console shows a message every ten ticks alongside a chart of the last 60 tick durations.](docs/screenshots/console.jpg)

A build failure or bot error pauses the world. Fix the code, save and press **Run**.

**Reset world** starts over with your latest code. To stop both servers, press **Ctrl+C** in the terminal running `pnpm dev`. Closing the browser leaves them running. Resetting or stopping discards the world and Memory. Your source files stay in place.

## Try the demo or work on the CLI

```sh
git clone https://github.com/Tigatok/create-screeps-ts-starter.git
cd create-screeps-ts-starter
pnpm install
pnpm dev
```

From this checkout, `node index.js create ../my-bot --pm pnpm` generates a separate project. For npm, use `--pm npm` and `npm run dev`. Run `node index.js --help` here or `pnpm exec tscreeps --help` in a generated project for all options.

## Where everything runs

Select any block on the dashboard's system map to inspect it. Both HTTP listeners bind to the loopback interface on your computer.

| Component                                                                                                       | What it does                                                                                                                                                                    |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bot source → esbuild                                                                                            | Watches your entry file and imports. Sends a bundled `main.js` with an inline source map to the local bot between ticks.                                                        |
| Dashboard at [127.0.0.1:43140](http://127.0.0.1:43140/)                                                         | The CLI process serves the page, schedules ticks and exposes a read-only JSON snapshot at `GET /state`.                                                                         |
| [XXScreeps](https://github.com/laverdet/xxscreeps) 0.2.1 at [127.0.0.1:43141](http://127.0.0.1:43141/room/W1N1) | A Node.js child process runs the engine, the isolated bot sandbox and the local game API.                                                                                       |
| [Community browser client](https://github.com/bastianh/screeps-client)                                          | Opens in guest mode through `xxscreeps-mod-client` 0.3.16. A small local [backend mod](runtime/visuals/backend.js) shows the bot's RoomVisual drawings to guests in this world. |
| World storage                                                                                                   | Each run gets its own temporary folder under `.tscreeps/`. Normal shutdown removes it. The dashboard shows up to 32,768 characters of Memory.                                   |

The dashboard shows the last completed bot tick, starting at `Game.time === 0`. The room client shows the world after that tick, typically one higher. The chart measures time spent advancing a tick, including communication with the engine. It excludes the wait between ticks and does not represent MMO CPU usage.

## Useful commands

| Run from the project                              | Result                                                                                                                        |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `pnpm doctor`                                     | Check the entry file, engine Node executable and local runtime cache. An empty cache before the first run is normal.          |
| `pnpm dev --no-open --port 4400 --game-port 4401` | Start without opening a browser or use different ports for a second project.                                                  |
| `pnpm dev --entry ../my-bot/src/main.ts`          | Try an existing bot without installing TScreeps into it.                                                                      |
| `pnpm check`                                      | Type-check and bundle the project's TypeScript. Hot reload only bundles.                                                      |
| `pnpm build`                                      | Write a CommonJS bundle to `dist/main.js`.                                                                                    |
| `pnpm test:game --ticks 100`                      | Run an independent world for up to 100 ticks and print bot logs.                                                              |
| `pnpm --silent test:game --ticks 100 --json`      | Emit one JSON result with success, tick count, last tick, any error and final Memory as a string. A failed run exits nonzero. |

Pass `--entry` to dev, test or build. Tests support 1 to 10,000 ticks and stop on the first bot error. You can leave the interactive world running while testing. With npm, use `npm run test:game -- --ticks 100`.

## Scope and development

This preview runs local, disposable worlds for trusted bot code. It does not upload to external servers, read Steam credentials or change your MMO account. XXScreeps is an independent implementation, so verify behavior on your intended server before deploying. The bot uses ordinary Screeps globals and exports `loop` without importing the development tools.

The CLI lives in [cli](cli), the dashboard is plain HTML, CSS and JavaScript in [dashboard](dashboard), and [runtime/bridge.mjs](runtime/bridge.mjs) connects to the pinned engine. npm installs native dependencies in the runtime cache separately from the bot's pnpm dependencies. Keep the engine version and its adapter in sync.

Run `pnpm check`, `pnpm test` and `pnpm test:live` before contributing. The live tests start temporary servers on free loopback ports and exercise real game ticks, reloads and resets. Set `TSCREEPS_DEBUG=1` to see engine diagnostics on stderr.

ISC license. This is an independent community project.
