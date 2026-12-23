import { hooks, registerGlobal } from 'xxscreeps/game/index.js'
import { inspect } from './inspect.js'

// A game mod keeps probes out of the player's compiled bundle and source map.
// Return only bounded data, using the same acknowledgment channel as the REPL.
let watches, pause, remaining, truncated
function capture(name, value) {
  if (!name || typeof name !== 'string') return
  if (remaining < 128 || watches.size >= 50) {
    truncated = true
    return
  }
  const copy = inspect(value, Math.min(12000, remaining))
  remaining -= JSON.stringify(copy).length + Math.min(name.length, 120)
  watches.set(name.slice(0, 120), copy)
}
registerGlobal(
  'debug',
  Object.freeze({
    watch(name, value) {
      if (typeof name === 'string') capture(name, value)
      else if (name && typeof name === 'object') {
        for (const key of Object.keys(name)) {
          const descriptor = Object.getOwnPropertyDescriptor(name, key)
          if (descriptor && 'value' in descriptor)
            capture(key, descriptor.value)
          if (truncated) break
        }
      }
    },
    pauseIf(condition, reason) {
      if (condition && !pause) {
        const stack = new Error().stack ?? ''
        pause = {
          reason:
            typeof reason === 'string' && reason.trim()
              ? reason.slice(0, 250)
              : 'debug.pauseIf',
          at: stack
            .split('\n')
            .find((line) => /\bmain(?:\.js)?:\d+:\d+/.test(line))
            ?.trim(),
        }
      }
    },
  }),
)
registerGlobal('__tscreepsInspect', (value) => JSON.stringify(inspect(value)))
hooks.register('runtimeConnector', {
  receive() {
    watches = new Map()
    pause = null
    remaining = 24000
    truncated = false
  },
  send(payload) {
    if (!(watches.size || pause || truncated)) return
    const value = JSON.stringify({ watches: [...watches], pause, truncated })
    ;(payload.evalAck ??= []).push({
      id: 'tscreeps:debug',
      result: { error: false, value },
    })
  },
})
