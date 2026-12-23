# Working with this bot

- Edit TypeScript in src. The game calls the exported loop once per tick. Use Screeps globals and keep Memory JSON-serializable.
- Run pnpm check, then pnpm --silent test:game --ticks 100 --json. For npm use npm run check and npm run test:game -- --ticks 100 --json. A nonzero status means a failed run. Bot time starts at 0.
- Use pnpm --silent run status --json to find active dashboards. Avoid stopping or restarting a user's world without permission.
- Each test creates a fresh local world at the saved tscreeps.json position when present. Baselines in .tscreeps/versions are user data. Preserve them. Keep any interactive session running. Resetting it discards progress.
- Avoid reading credentials or deploying to external servers. Keep game decisions in the player's code.
- For local inspection use debug.watch({ variable }) and debug.pauseIf(condition, reason). They capture in the dashboard only. Keep arguments side-effect-free. Console expressions run inside the selected bot after its next loop and can mutate the world.
