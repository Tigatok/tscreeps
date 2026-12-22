# My Screeps bot

Use Node 24 and npm 11. Run `pnpm dev` or `npm run dev`. The first run installs a pinned local XXScreeps runtime into `.tscreeps/`. Some platforms need Python 3 and C++ build tools for native modules.

Pick a starting room and a spawn tile. **Save & start** remembers the position in `tscreeps.json`. Use **Settings** to update the defaults. Headless tests and `--no-open` skip the picker.

Click **Room** on the dashboard. Edit the label in `src/main.ts` and save to deploy it locally. The next tick refreshes the sandbox. The following tick runs your edit. The world and Memory survive edits. TypeScript diagnostics update while the bot runs. Bundling failures and bot exceptions pause the game.

**Save as baseline** captures the live build and its source map under `.tscreeps/versions/`. Select a saved version to start an isolated world. Compare it with a new live world at the same position using **Run to tick**. Switch worlds in the sidebar. **Settings** can optionally archive saves in a separate local Git repository.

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
