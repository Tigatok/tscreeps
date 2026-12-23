// Runs inside a dedicated XXScreeps process. Keep version-specific imports here.
// Let the parent schedule individual ticks so reloads and steps never overlap.
import { stripVTControlCharacters } from 'node:util'
process.argv.splice(1, 1)
await import('xxscreeps/loader')
const { Database, Shard } = await import('xxscreeps/engine/db/index.js')
const { getServiceChannel } = await import('xxscreeps/engine/service/index.js')
const { getConsoleChannel, getAckChannel, runnerUserChannel } =
  await import('xxscreeps/engine/runner/model.js')
const { findUserByName } = await import('xxscreeps/engine/db/user/index.js')
const { saveContent } = await import('xxscreeps/engine/db/user/code.js')
const { loadUserMemoryString } =
  await import('xxscreeps/mods/meta/memory/model.js')

const send = (message) => {
  if (process.connected) process.send(message)
}
await using db = await Database.connect()
await using shard = await Shard.connect(db, 'shard0')
const id = await findUserByName(db, 'Local')
if (!id) throw Error('Local player is missing')
const control = getServiceChannel(shard)
using services = await control.subscribe()
using output = await getConsoleChannel(shard, id).subscribe()
let paused = false
services.listen(({ type }) => {
  if (type === 'mainConnected' && !paused) {
    paused = true
    void control.publish({ type: 'pause' })
  }
})
// All JavaScript is evaluated by XXScreeps after loop(), in the player
// isolate. The bridge only sends strings and collects serialized snapshots.
using replies = await getAckChannel(shard, id).subscribe()
const runner = runnerUserChannel(shard, id)
let probes,
  results = []
replies.listen(({ id: key, result }) => {
  if (!key.startsWith('tscreeps:')) return
  try {
    if (key === 'tscreeps:debug') probes = JSON.parse(result.value)
    else {
      const index = Number(key.slice('tscreeps:'.length))
      if (!Number.isSafeInteger(index) || index < 0 || index >= 10) return
      results[index] = result.error
        ? { failure: String(result.value).slice(0, 1024) }
        : { value: JSON.parse(result.value) }
    }
  } catch {}
})
let logs = []
output.listen((raw) => {
  for (const { fd, data } of JSON.parse(raw)) {
    logs.push({
      error: fd === 2,
      text: stripVTControlCharacters(data).slice(0, 3500),
    })
  }
})
shard.channel.listen(async (message) => {
  if (message.type !== 'tick') return
  const memory = (await loadUserMemoryString(shard, id)) ?? '{}'
  const preview = process.argv.includes('--no-backend')
    ? memory
    : memory.slice(0, 32768)
  send({
    type: 'tick',
    tick: message.time - 1,
    memory: preview,
    memoryBytes: Buffer.byteLength(memory),
    truncated: preview.length !== memory.length,
    logs,
    probes,
    results,
  })
  probes = undefined
  results = []
  logs = []
})
process.on('message', async ({ type, code, revision, expressions = [] }) => {
  if (type === 'tick') {
    for (const [index, expr] of expressions.entries()) {
      await runner.publish({
        type: 'eval',
        payload: {
          ack: 'tscreeps:' + index,
          echo: false,
          expr: '__tscreepsInspect((\n' + expr.replace(/;\s*$/, '') + '\n))',
        },
      })
    }
    await control.publish({ type: 'pausedTick' })
  }
  if (type === 'code') {
    await saveContent(db, id, 'main', new Map([['main.js', code]]))
    send({ type: 'loaded', revision })
  }
})
process.once('disconnect', () => process.exit())
await import('xxscreeps/engine/service/launcher.js')
process.exit()
