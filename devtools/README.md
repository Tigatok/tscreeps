# Local DevTools

Run a bot in a disposable Screeps world. Save a change, step a tick and inspect the result. The local commands use a temporary player and never upload your bot. No Docker, Steam API key, MMO token or `.env` file is needed.

## First run

Use Node 24 with npm 11, pnpm, Git, Python 3 and a C++ build toolchain. For macOS, install the Xcode Command Line Tools. The generated project pins the tested Node version in `.nvmrc`. Run these commands in the **bot project root**.

```sh
nvm install        # if you use nvm
pnpm install
pnpm dev:setup     # build native engine dependencies once
pnpm test:game 10
```

The example prints `Completed 10 ticks. Final Memory: {"runs":10}`. Each invocation starts fresh. Omit the count for 100 ticks or choose 1–10,000. A build failure or uncaught bot exception exits with a nonzero status. To try this, uncomment the line that throws on tick 7 in `src/main.ts`, run the test again, and check the TypeScript line in the error. Undo the edit before continuing.

The headless command works without the game client. It runs the bot with esbuild, which skips type checking. Use `pnpm exec tsc --noEmit` separately to check types.

## See the room

Install your own copy of **Screeps World** through Steam. Run `pnpm dev` and open [the dashboard](http://127.0.0.1:43128). Look for a ring and tick number in room W0N1. Change the color in `src/main.ts`, save and watch the next tick.

- **Pause** and **Step** let you advance one tick at a time. **+10** advances ten ticks and pauses. The speed button changes the delay between ticks.
- **Console & Memory** shows recent logs and a preview of Memory. The dashboard keeps up to 50 log lines and the first 32,768 characters of Memory.
- Saving a source file under the entry file's directory reloads the bundle and keeps the world and Memory. A failed build or bot exception pauses the run. Fix the error, save and press **Run** or **Step**.
- **Reconnect** reloads the client view. **Reset world** discards the run, including Memory, and starts a fresh world. Ctrl+C stops the server and discards the run.

The [Screepers client proxy](https://github.com/screepers/steamless-client) uses your installed `package.nw` and contacts screeps.com for a version check. No game client or assets are distributed with the starter. If auto-detection fails or ports are occupied, set these variables in your shell.

```sh
SCREEPS_NW_PATH="/path/to/Screeps/package.nw" pnpm dev
SCREEPS_DEV_PORT=43148 pnpm dev
```

The dashboard, client proxy and game API use three consecutive loopback ports starting at 43128 by default. Keep them private and only run trusted code. The [Screeps server mockup](https://github.com/screepers/screeps-server-mockup) runs the engine on a small test world. It does not simulate the whole MMO.

## Try an existing bot

Generate a separate project with `--devtools` and complete setup there. From that project, point either command at an existing entry file that exports `loop`. Install any imports in the original bot first.

```sh
pnpm test:game 10 ../my-existing-bot/src/main.ts
pnpm dev ../my-existing-bot/src/main.ts
```

## Contributing

From the **starter repository root**, run `npm test` for packaging and generator tests. Run `npm --prefix devtools run setup` followed by `npm run test:engine` for native engine checks. Add new template or runtime files to the root `package.json` files list. This list also controls which files the generator copies.

The engine depends on native modules and uses internal backend APIs. After changing Node versions or the locked engine dependencies, rerun setup and verify both tests and the live room. The live workflow has been tested on macOS with Apple Silicon.
