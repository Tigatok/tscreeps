// Runs inside the player isolate. Copy now, before a later mutation or the
// engine releasing the object at the end of the tick. No custom inspectors,
// toJSON, or arbitrary user-defined getters.
const special = (text) => ({ text })
export function inspect(value, limit = 16000) {
  const path = new Set()
  let budget = 200
  function visit(v, depth) {
    let added = false
    try {
      if (v === null || typeof v === 'boolean') return v
      if (typeof v === 'number')
        return Number.isFinite(v) ? v : special(String(v))
      if (typeof v === 'string')
        return v.length > 1200 ? v.slice(0, 1200) + '…' : v
      if (typeof v === 'bigint') return special(String(v).slice(0, 1200) + 'n')
      if (typeof v === 'function') return special('[Function]')
      if (typeof v !== 'object') return special(String(v).slice(0, 200))
      if (path.has(v)) return special('[Circular]')
      const proto = Object.getPrototypeOf(v)
      const ctor =
        proto && Object.getOwnPropertyDescriptor(proto, 'constructor')?.value
      const array = Array.isArray(v)
      const label = array
        ? 'Array(' + v.length + ')'
        : typeof ctor?.name === 'string'
          ? ctor.name.slice(0, 80)
          : 'Object'
      if (depth >= 5 || budget <= 0) return special('[' + label + ' …]')
      path.add(v)
      added = true
      const entries = []
      let more = false
      const add = (key, child) => {
        --budget
        entries.push([key.slice(0, 128), visit(child, depth + 1)])
      }
      if (v instanceof Map || v instanceof Set) {
        const pairs =
          v instanceof Map
            ? Map.prototype.entries.call(v)
            : Set.prototype.values.call(v)
        for (const child of pairs) {
          if (entries.length >= 40 || budget <= 0) {
            more = true
            break
          }
          add(String(entries.length), child)
        }
      } else {
        for (const key of Object.keys(v)) {
          if (entries.length >= 40 || budget <= 0) {
            more = true
            break
          }
          const descriptor = Object.getOwnPropertyDescriptor(v, key)
          if (descriptor && 'value' in descriptor) add(key, descriptor.value)
          else {
            --budget
            entries.push([key.slice(0, 128), special('[Getter]')])
          }
        }
        // Screeps object properties are often implemented on a prototype.
        const gameObject = [
          'RoomPosition',
          'Room',
          'Creep',
          'Source',
          'Structure',
          'RoomObject',
        ].some(
          (name) =>
            typeof globalThis[name] === 'function' &&
            v instanceof globalThis[name],
        )
        if (gameObject && budget > 0) {
          for (const key of [
            'id',
            'name',
            'pos',
            'x',
            'y',
            'roomName',
            'structureType',
            'my',
            'hits',
            'hitsMax',
            'store',
            'spawning',
            'level',
            'energy',
            'energyCapacity',
            'ticksToLive',
          ]) {
            if (budget <= 0 || entries.length >= 40) {
              more = true
              break
            }
            if (Object.hasOwn(v, key) || !(key in v)) continue
            try {
              add(key, v[key])
            } catch {}
          }
        }
      }
      return { label, entries, more }
    } catch {
      return special('[Unavailable]')
    } finally {
      if (added) path.delete(v)
    }
  }
  const result = visit(value, 0)
  if (JSON.stringify(result).length <= limit) return result
  if (result?.entries) {
    result.more = true
    while (result.entries.length && JSON.stringify(result).length > limit)
      result.entries.pop()
    return result
  }
  return special('[Value too large]')
}
