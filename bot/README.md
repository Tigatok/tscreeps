# My Screeps bot

Use Node 24 and npm 11. Run `pnpm dev` or `npm run dev`. The first run installs a pinned local XXScreeps runtime into `.tscreeps/`. Some platforms need Python 3 and C++ build tools for native modules.

Pick a starting room and a spawn tile. **Save & start** remembers the position in `tscreeps.json`. Use **Settings** to update the defaults. Headless tests and `--no-open` skip the picker.

The dashboard opens on **Room** with Console, Memory, Watches and Activity. Edit the label in `src/main.ts` and save to deploy it locally. The next tick refreshes the sandbox. The following tick runs your edit. The world and Memory survive edits. TypeScript diagnostics update while the bot runs. Bundling failures and bot exceptions pause the game.

Press **P** to pause or resume, **N** to step one tick and **Shift + N** to step ten. Shortcuts stay inactive while typing or using menus and dialogs. Expand any panel and press **Esc** to restore the layout. **Reset world** reuses the room and spawn unless you choose **Change placement**. **Overview** shows the system map and tick performance.

In **Console**, enter `Game.spawns.Spawn1` and expand the result. **Evaluate & step** advances one tick when paused. **Pin** reruns an expression after every bot loop. Expressions can change the world, so pin observations only.

Inside `loop()`, use `debug.watch({ count })` to capture a local variable or `debug.watch('sample', { tick: Game.time })` for a named object. Add `debug.pauseIf(Game.time === 20, 'Checkpoint')` to pause after a specific tick. Open **Watches** to inspect recent snapshots without rewinding the game. Probes are no-ops in standalone builds and headless tests.

**Worlds → Save as baseline** captures the live build and its source map under `.tscreeps/versions/`. Select a saved version to start an isolated world. Compare it with a new live world at the same position using **Run to tick**. Use **Worlds** to switch between them. **Settings** can optionally archive saves in a separate local Git repository.

Use a second terminal in this directory.

| Command                      | Result                                                                  |
| ---------------------------- | ----------------------------------------------------------------------- |
| `pnpm run status`            | Show the ports, processes, tick and type check.                         |
| `pnpm run restart`           | Reset the oldest open world.        |
| `pnpm run stop`              | Shut down the game and dashboard.                                       |
| `pnpm run doctor`            | Check your environment.                                                 |
| `pnpm check`                 | Type-check and build.                                                   |
| `pnpm test:game --ticks 100` | Test a separate world. Use `npm run test:game -- --ticks 100` with npm. |

**Ctrl+C** in the first terminal or the dashboard power button stops the dashboard and all worlds. Restarting and stopping discard the world and Memory. If multiple sessions are running, select a dashboard with `--port`.

Keep `tscreeps-cli.tgz` if your package.json refers to it. Upgrade with `pnpm add -D -E @tigatok/create-tscreeps@alpha`.
