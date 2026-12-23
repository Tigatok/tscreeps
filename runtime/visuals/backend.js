import { readFileSync } from 'node:fs'
import { hooks } from 'xxscreeps/backend/index.js'
import { findUserByName } from 'xxscreeps/engine/db/user/index.js'
import { loadVisuals } from 'xxscreeps/mods/meta/visual/model.js'

// Wrap the client middleware only for the dashboard iframe. A standalone
// game tab keeps its own keyboard behavior.
const shortcuts = readFileSync(
  new URL('./shortcuts.js', import.meta.url),
  'utf8',
)
hooks.register('middleware', (koa) => {
  // The client consumes room requests without calling the next handler.
  // Its mod may register first, regardless of the order in the config.
  koa.middleware.unshift(async (ctx, next) => {
    await next()
    if (
      ctx.path.startsWith('/room/') &&
      ctx.query.tscreeps === '1' &&
      ctx.response.is('html') &&
      typeof ctx.body === 'string'
    ) {
      ctx.body = ctx.body.replace(
        '</body>',
        () => '<script>' + shortcuts + '</script></body>',
      )
    }
  })
})

// This mod is only enabled on disposable, single-bot loopback worlds.
// Show the bot's RoomVisual drawings in the guest client without signing in.
hooks.register('roomSocket', async (shard, userId, room) => {
  if (userId != null) return
  const player = await findUserByName(shard.db, 'Local')
  if (!player) return
  return [
    () => {},
    async () => ({ visual: await loadVisuals(shard, player, room) }),
  ]
})
