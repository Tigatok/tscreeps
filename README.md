# TScreeps

Write a TypeScript bot for [Screeps World](https://screeps.com/), run it on your own machine and see each tick in a browser. One dashboard runs your live code and saved versions in independent XXScreeps worlds. No Docker, Steam account or game credentials required.

![The Room dashboard with Spawn1 selected and Console, Memory, Watches and Activity visible together.](docs/screenshots/dashboard.jpg)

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

Developing the CLI itself? See [Run a checkout](CONTRIBUTING.md#run-a-checkout) to test local changes.

The dashboard opens while the game starts. You can also visit [localhost:43140](http://localhost:43140/) or [127.0.0.1:43140](http://127.0.0.1:43140/). The first run downloads the engine and browser client, then prepares the native sandbox. Python 3 and a C++ toolchain may be needed if a prebuilt binary is unavailable. Subsequent runs reuse the runtime in `.tscreeps/`.

### Choose a starting room

The first interactive launch asks you to pick a room and click an open tile. **Use W1N1** restores the original start at (25, 25). **Save & start** records the exact room and coordinates in `tscreeps.json`, including when you use **Random room**. Subsequent launches start automatically.

![Room picker with the local map, terrain preview and spawn coordinates](docs/screenshots/room-picker.jpg)

Open **Settings** to change the defaults. Running worlds keep their current location and tick interval. The entry path applies on the next CLI launch. You can also edit `tscreeps.json` before starting the CLI.

```json
{
  "entry": "src/main.ts",
  "world": { "room": "W1N1", "spawn": { "x": 25, "y": 25 } },
  "tickSpeed": 700,
  "git": false
}
```

`tickSpeed` is the target interval in milliseconds at 1× speed. `pnpm dev --no-open`, CI and headless tests skip the picker. They use the saved position or the original W1N1 default. An explicit `--entry` takes precedence over the saved file path.

## See your first edit in the room

The dashboard opens on **Room**. Click the ring around your spawn to inspect **Spawn1**. The starter bot draws the ring and tick label. Change `color` in [src/main.ts](src/main.ts) and save. The next tick refreshes the sandbox and the following tick runs your edit. The world and Memory survive the rebuild.

![Room W1N1 with Spawn1 selected, its properties on the right and the bot's ring and tick label visible.](docs/screenshots/room.jpg)

On a desktop, **Console**, **Memory**, **Watches** and **Activity** stay visible alongside the room. Each panel scrolls independently. Use the expand button in a panel's upper right corner to give it the whole workspace. Press **Esc** to restore the layout. On narrow screens, the panels stack and **Properties** switches between the map and the room inspector.

### Debug one tick at a time

| Key | Action |
| --- | --- |
| **P** | Pause or resume the selected world |
| **N** | Advance one tick and pause |
| **Shift + N** | Advance ten ticks and pause |

These shortcuts also work after clicking the embedded room. They stay inactive while typing or using a menu or dialog. Press **Esc** to leave the console input.

Try **P**, then **Shift + N**. The starter bot logs every ten ticks. Look for a new line in **Console** and the updated `runs` counter in **Memory**.

### Try an expression in Console

Enter `Game.spawns.Spawn1` and expand the result, or try `Object.keys(Game.creeps)` and `Memory.runs`. **Tab** completes common expressions. **↑** and **↓** recall commands for the selected world. Click a previous expression to edit it.

XXScreeps evaluates JavaScript expressions inside the selected player's sandbox **after** the next `loop()`. While paused, **Evaluate & step** runs one tick. Each result shows its bot tick. A syntax error or missing variable appears in Console. Your bot can keep running.

**Pin** evaluates an expression on each subsequent bot tick and adds it to **Watches**. Expressions can change your game and use the bot's execution budget. Pin observations you trust, since side effects repeat. Click the chip in Watches to remove a pin.

![Console with an expanded spawn object and a paused evaluation prompt](docs/screenshots/eval.jpg)

### Inspect a local variable

A local variable disappears when its function returns. Call `debug.watch` at the line you want to inspect. For example, try these lines inside the starter's `loop()`, after it updates `Memory.runs`.

```ts
const count = Object.keys(Game.creeps).length
debug.watch({ count })
debug.watch('sample', { tick: Game.time, runs: Memory.runs })
debug.pauseIf(Game.time === 20, 'Reached the checkpoint')
```

Start a fresh world and choose **Run to tick** with a target above 20. The bot finishes tick 20, then pauses with the reason and source location. **View watches** opens that tick. The snapshot records the value at the call, before any later mutation. Reusing a name in one tick keeps the last capture.

Drag the timeline, enter a tick, or use the arrows to inspect earlier captures. **Latest** follows the live world again. Viewing history leaves the simulation alone. Numeric watches show the previous value, change and recent trend.

![Watch history showing local variables and a pinned Memory expression](docs/screenshots/watches.jpg)

Each world retains up to 500 ticks or 4 MiB of watch history in the CLI, outside bot Memory. Large objects are previewed with depth and size limits. Resetting or closing a world clears its history, commands and pins. Saved baselines retain compiled probes. Standalone builds and headless tests supply no-op probes, so keep their arguments free of side effects.

### Live edits

Saving deploys your edit to the local game automatically. TypeScript checks run in the background and report errors in the dashboard and terminal. A type error alone lets the game keep running. A bundling failure or bot exception pauses it. Stack traces point back to the original TypeScript line where a source mapping is available. Fix the error, save and press **Run**.

## Compare two builds

1. In **Development**, open **Worlds**, click **Save as baseline** and give the current build a name.
2. Edit `src/main.ts` or any import. Only worlds using **Live source** receive the change.
3. Open **Worlds** and click the saved name under **Baselines**. Check its room and tile, leave **Pause at tick 0** checked, and start the world.
4. Choose **Worlds → New world** and start **Live source** at the same position, also paused. You can instead reset Development if you are willing to discard its current Memory.
5. In each world, choose **Run to tick** and enter the same future tick, such as 500. Switch between them in **Worlds** to inspect the room, console and Memory. Each runs at full speed until the target, a conditional pause or an error.

Each world has its own clock, game port, process and Memory. Tick 0 is the first completed bot tick. Matching the room, spawn and tick helps isolate code changes, though random behavior can still differ.

Baselines persist in `.tscreeps/versions/` and contain the compiled bot, bundled imports and source map with embedded sources. They start with fresh Memory. Keep this directory private. Removing it deletes your saved versions.

**Git history** is optional and off by default. Enable it in **Settings** to also archive future saves in a separate local Git repository. TScreeps leaves your project branch, index and remotes alone. Inspect that history with `git --git-dir=.tscreeps/versions/history.git log --oneline`.

### Manage your server

While `pnpm dev` is running, use a second terminal in the same bot folder.

```sh
pnpm run status
pnpm run restart
pnpm run stop
```

**Reset world** asks you to confirm the current room and spawn. Check **Pause at tick 0** to inspect the first tick, or choose **Change placement** to reopen the room picker. Reset clears that world's Memory, console, pins and watch history. The square **Stop world** button closes only that world. The dashboard can stay open with zero worlds. `pnpm run restart` targets the oldest open world on that dashboard.

**Ctrl+C**, `pnpm run stop` and the dashboard power button stop the dashboard and all of its worlds. Closing the browser leaves them running. Resetting or stopping a world discards its game state. Your source files, project preferences and baselines stay in place.

If you have multiple sessions in this folder, select one with `--port`, for example `pnpm run stop --port 4400`. For scripts, `pnpm --silent run status --json` lists the project's active sessions.

### Update a bot

Run `pnpm add -D -E @tigatok/create-tscreeps@alpha` in your bot directory to upgrade the CLI without regenerating your source. This also works for a project that currently uses the local archive. After verifying `pnpm check`, commit the changed package manifest and lockfile. Only remove `tscreeps-cli.tgz` once the manifest no longer references it.

Projects created before alpha.4 can opt into the TypeScript declarations by creating `src/debug.d.ts` with this one line. Leave any existing declarations intact. New projects already include the types.

```ts
/// <reference types="@tigatok/create-tscreeps" />
```

Older projects can use `pnpm exec tscreeps status`, `pnpm exec tscreeps restart` and `pnpm exec tscreeps stop` directly if they lack the corresponding scripts. For npm projects use `npm run dev` and pass extra options after `--`.

## Where everything runs

Open **Overview** for the system map, activity log and tick performance chart. Select a block to inspect the current build, engine, room client or storage. All HTTP listeners bind to the loopback interface on your computer.

![Overview with the system map, activity log and tick performance chart](docs/screenshots/overview.jpg)

| Component                                                                                                       | What it does                                                                                                                                                                    |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bot source → esbuild                                                                                            | Watches your entry file and imports. Sends a bundled `main.js` to the local bot between ticks. Source maps stay in the CLI.                                                     |
| Dashboard at [127.0.0.1:43140](http://127.0.0.1:43140/)                                                         | The CLI process serves the page, schedules ticks and exposes a read-only JSON snapshot at `GET /state`.                                                                         |
| [XXScreeps](https://github.com/laverdet/xxscreeps) 0.2.1 at [127.0.0.1:43141](http://127.0.0.1:43141/room/W1N1) | Each world gets a Node.js process and its own game port. The first uses 43141 by default.                                                                                       |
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
