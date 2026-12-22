import { build, mapError } from './build.js'
import { ensureEngine, version } from './setup.js'
import { World } from './world.js'

export async function testBot(entry, ticks, json, setup) {
  if (!Number.isInteger(ticks) || ticks < 1 || ticks > 10000)
    throw Error('Choose 1 to 10000 ticks.')
  const report = (s) => {
    if (!json) console.error(s)
  }
  const { code, map } = await build(entry)
  const world = new World()
  const abort = new AbortController()
  const stop = () => {
    abort.abort()
    void world.close()
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  try {
    await ensureEngine(report, abort.signal)
    let frame = await world.start(code, 0, report, setup)
    for (let count = 1; count <= ticks; count++) {
      if (count !== 1) frame = await world.tick()
      const { tick, logs, memory } = frame
      if (tick !== count - 1) throw Error('Unexpected engine tick ' + tick)
      for (const row of logs) if (row.error) row.text = mapError(row.text, map)
      const error = logs.find((row) => row.error)?.text
      if (!json) for (const row of logs) console.log('[' + tick + ']', row.text)
      if (error || count === ticks) {
        if (error) process.exitCode = 1
        const result = {
          ok: !error,
          engine: 'xxscreeps@' + version,
          ticks: count,
          tick,
          error,
          memory,
        }
        console.log(
          json
            ? JSON.stringify(result)
            : error
              ? 'Bot failed on tick ' + tick
              : 'Completed ' + count + ' ticks. Final Memory: ' + memory,
        )
        break
      }
    }
  } finally {
    await world.close()
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
  }
}
