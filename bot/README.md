# My Screeps bot

Use Node 24 and npm 11. With pnpm, run `pnpm dev`. With npm, use `npm run dev`. The first run installs a pinned local XXScreeps runtime into `.tscreeps/`. Some platforms need Python 3 and C++ build tools for native modules.

Open the printed dashboard URL. Click **Room** to see the game. Change the label in `src/main.ts` and save. The first tick after a reload refreshes the sandbox. The following tick runs your edit. The world and Memory survive edits. **Reset world** and Ctrl+C discard this disposable session.

Use `pnpm check` to type-check and build, `pnpm test:game --ticks 100` to run a separate world, and `pnpm doctor` to inspect setup. With npm, use `npm run test:game -- --ticks 100`. The bot runs locally. No deployment credentials are needed.
