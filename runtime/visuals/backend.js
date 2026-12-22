import { hooks } from 'xxscreeps/backend/index.js'
import { findUserByName } from 'xxscreeps/engine/db/user/index.js'
import { loadVisuals } from 'xxscreeps/mods/meta/visual/model.js'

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
