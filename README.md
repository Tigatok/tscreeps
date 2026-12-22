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
> - [Original starter (0.x)](https://github.com/Tigatok/tscreeps/tree/legacy/0.x)
> - [Last original release (v0.2.6)](https://github.com/Tigatok/tscreeps/tree/starter-v0.2.6)
>
> Existing projects can continue using the original starter.

## Start a bot

Use **Node.js 24** with npm 11 and pnpm 10. If you use nvm, run `nvm install 24` first.

To use the npm alpha, run these commands in the parent directory where you want to create your bot.

```sh
pnpm create @tigatok/tscreeps@alpha my-bot
cd my-bot
pnpm dev
```

Choose an empty directory. The generator installs the CLI and project dependencies. Add `--agents` to the first command for a short [AGENTS.md](bot/AGENTS.md) with local test commands, or `--no-install` to skip installation.

**Using GitHub before the alpha is available?** Run [the checkout instructions](CONTRIBUTING.md#run-a-checkout) to use local changes. Once the changes reach `main`, you can also use `pnpm dlx github:Tigatok/tscreeps#main my-bot --local`. This saves the CLI as `tscreeps-cli.tgz`. Keep that file with your bot until you switch to npm.

The dashboard opens while the game starts. You can also visit [localhost:43140](http://localhost:43140/) or [127.0.0.1:43140](http://127.0.0.1:43140/). The first run downloads the engine and browser client, then prepares the native sandbox. Python 3 and a C++ toolchain may be needed if a prebuilt binary is unavailable. Subsequent runs reuse the runtime in `.tscreeps/`.

## See your first edit in the room

Open **Room** and click the ring in the middle of W1N1 to inspect **Spawn1**. The starter bot draws the ring and tick label. Change `color` in [src/main.ts](src/main.ts) and save. The next tick refreshes the sandbox and the following tick runs your edit. The world and Memory survive the rebuild.

![Room W1N1 paused at bot tick 64 with Spawn1 selected, its properties on the right and the bot's ring and tick label visible.](docs/screenshots/room.jpg)

### Debug one tick at a time

Press **Pause**, then **Step** to advance one tick. The starter bot logs a message every ten ticks, so press **+10** and look for a new line in **Console**. Open **Memory** to see the updated `runs` counter.

![The bot console shows a message every ten ticks alongside a chart of the last 60 tick durations.](docs/screenshots/console.jpg)

Saving deploys your edit to the local game automatically. TypeScript checks run in the background and report errors in the dashboard and terminal. A type error alone lets the game keep running. A bundling failure or bot exception pauses it. Stack traces point back to the original TypeScript line where a source mapping is available. Fix the error, save and press **Run**.

### Manage your server

While `pnpm dev` is running, use a second terminal in the same bot folder.

```sh
pnpm run status
pnpm run restart
pnpm run stop
```

**Restart** and **Reset world** start a fresh XXScreeps world while the dashboard stays open. **Stop**, the dashboard power button, and **Ctrl+C** in the launching terminal shut down both servers. Closing the browser leaves them running. Restarting or stopping discards the world and Memory. Your source files stay in place.

If you have multiple sessions in this folder, select one with `--port`, for example `pnpm run stop --port 4400`. For scripts, `pnpm --silent run status --json` lists the project's active sessions.

### Update a bot

Once the alpha is published, run `pnpm add -D -E @tigatok/create-tscreeps@alpha` in your bot directory to upgrade the CLI without regenerating your source. This also works for a project that currently uses the local archive. After verifying `pnpm check`, commit the changed package manifest and lockfile. Only remove `tscreeps-cli.tgz` once the manifest no longer references it.

Older projects can use `pnpm exec tscreeps status`, `pnpm exec tscreeps restart` and `pnpm exec tscreeps stop` directly if they lack the corresponding scripts. For npm projects use `npm run dev` and pass extra options after `--`.

## Where everything runs

Select any block on the dashboard's system map to inspect it. Both HTTP listeners bind to the loopback interface on your computer.

| Component                                                                                                       | What it does                                                                                                                                                                    |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bot source → esbuild                                                                                            | Watches your entry file and imports. Sends a bundled `main.js` to the local bot between ticks. Source maps stay in the CLI.                                                     |
| Dashboard at [127.0.0.1:43140](http://127.0.0.1:43140/)                                                         | The CLI process serves the page, schedules ticks and exposes a read-only JSON snapshot at `GET /state`.                                                                         |
| [XXScreeps](https://github.com/laverdet/xxscreeps) 0.2.1 at [127.0.0.1:43141](http://127.0.0.1:43141/room/W1N1) | A Node.js child process runs the engine, the isolated bot sandbox and the local game API.                                                                                       |
| [Community browser client](https://github.com/bastianh/screeps-client)                                          | Opens in guest mode through `xxscreeps-mod-client` 0.3.16. A small local [backend mod](runtime/visuals/backend.js) shows the bot's RoomVisual drawings to guests in this world. |
| World storage                                                                                                   | Each run gets its own temporary folder under `.tscreeps/`. Normal shutdown removes it. The dashboard shows up to 32,768 characters of Memory.                                   |

The dashboard shows the last completed bot tick, starting at `Game.time === 0`. The room client shows the world after that tick, typically one higher. The chart measures time spent advancing a tick, including communication with the engine. It excludes the wait between ticks and does not represent MMO CPU usage.

## Useful commands

| Run from the project                              | Result                                                                                                                        |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `pnpm run doctor`                                 | Check the entry file, engine Node executable and local runtime cache. An empty cache before the first run is normal.          |
| `pnpm dev --no-open --port 4400 --game-port 4401` | Start without opening a browser or use different ports for a second project.                                                  |
| `pnpm dev --entry ../my-bot/src/main.ts`          | Try an existing bot without installing TScreeps into it.                                                                      |
| `pnpm check`                                      | Type-check and bundle the project's TypeScript. Live checks are advisory.                                                     |
| `pnpm build`                                      | Write a CommonJS bundle to `dist/main.js`.                                                                                    |
| `pnpm test:game --ticks 100`                      | Run an independent world for up to 100 ticks and print bot logs.                                                              |
| `pnpm --silent test:game --ticks 100 --json`      | Emit one JSON result with success, tick count, last tick, any error and final Memory as a string. A failed run exits nonzero. |

Pass `--entry` to dev, test or build. Tests support 1 to 10,000 ticks and stop on the first bot error. You can leave the interactive world running while testing. With npm, use `npm run test:game -- --ticks 100`.

## Scope and development

This preview runs local, disposable worlds for trusted bot code. It does not upload to external servers, read Steam credentials or change your MMO account. XXScreeps is an independent implementation, so verify behavior on your intended server before deploying. The bot uses ordinary Screeps globals and exports `loop` without importing the development tools.

The CLI lives in [cli](cli), the dashboard is plain HTML, CSS and JavaScript in [dashboard](dashboard), and [runtime/bridge.mjs](runtime/bridge.mjs) connects to the pinned engine. npm installs native dependencies in the runtime cache separately from the bot's pnpm dependencies. Keep the engine version and its adapter in sync.

See [Contributing](CONTRIBUTING.md) for the checkout, test suite and npm release process.

ISC license. This is an independent community project.
