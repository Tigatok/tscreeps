import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { cache } from './setup.js'

export const defaultWorld = { room: 'W1N1', spawn: { x: 25, y: 25 } }
const defaults = {
  entry: 'src/main.ts',
  world: defaultWorld,
  tickSpeed: 700,
  git: false,
}

// Read the exact shard imported by our pinned XXScreeps runtime. Only expose
// terrain and legal startup tiles, never a running world's database.
let terrain
export function atlas() {
  if (!terrain) {
    const file = path.join(
      cache,
      'node_modules/xxscreeps/scripts/data/shard.json',
    )
    const shard = JSON.parse(readFileSync(file, 'utf8'))
    terrain = Object.create(null)
    for (const [name, { layout }] of Object.entries(shard)) {
      if (!layout.some((row) => row.includes('@'))) continue
      // The engine also rejects tiles next to an open exit. Mark those
      // up front so the dashboard and headless validation agree.
      const rows = layout.map((row) => [...row])
      for (let i = 0; i < 50; i++) {
        for (const [x, y] of [
          [i, 0],
          [i, 49],
          [0, i],
          [49, i],
        ]) {
          if ('#?'.includes(layout[y][x])) continue
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              if ([' ', ','].includes(rows[y + dy]?.[x + dx]))
                rows[y + dy][x + dx] = '-'
            }
        }
      }
      terrain[name] = rows.map((row) => row.join(''))
    }
  }
  return terrain
}
function location(world) {
  const { room, spawn: { x, y } = {} } = world
  if (
    typeof room !== 'string' ||
    !/^W\d+N\d+$/.test(room) ||
    ![x, y].every((n) => Number.isInteger(n) && n > 0 && n < 49)
  )
    throw Error('Choose a room and a tile inside its border.')
  return { room, spawn: { x, y } }
}
export function validateWorld(world) {
  const result = location(world)
  const {
    room,
    spawn: { x, y },
  } = result
  if (![' ', ','].includes(atlas()[room]?.[y]?.[x]))
    throw Error('Choose an open tile in a selectable room.')
  return result
}

function settings(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw Error('Expected an object.')
  const { entry, world, tickSpeed, git } = { ...defaults, ...input }
  if (
    typeof entry !== 'string' ||
    !entry.trim() ||
    entry.includes('\0') ||
    path.isAbsolute(entry) ||
    entry.split(/[\\/]/).includes('..')
  )
    throw Error('Use an entry path inside this project.')
  if (!Number.isInteger(tickSpeed) || tickSpeed < 50 || tickSpeed > 60000)
    throw Error('Choose a tick interval between 50 and 60,000 ms.')
  if (typeof git !== 'boolean') throw Error('git must be true or false.')
  return { entry, world: location(world), tickSpeed, git }
}

export function preferences(dir = process.cwd()) {
  const file = path.join(dir, 'tscreeps.json')
  let original
  try {
    original = readFileSync(file, 'utf8')
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
  }
  let values
  try {
    values = settings(original === undefined ? {} : JSON.parse(original))
  } catch (err) {
    throw Error('Check tscreeps.json. ' + err.message)
  }
  return {
    values,
    configured: original !== undefined,
    save(input) {
      const next = settings(input)
      validateWorld(next.world)
      if (
        next.entry !== values.entry &&
        !statSync(path.join(dir, next.entry), {
          throwIfNoEntry: false,
        })?.isFile()
      )
        throw Error('Choose an existing entry file inside the project.')
      const tmp = file + '.' + randomUUID()
      if (original !== undefined && readFileSync(file, 'utf8') !== original)
        throw Error(
          'tscreeps.json changed outside the dashboard. Restart the CLI to reload it.',
        )
      const data =
        JSON.stringify({ ...JSON.parse(original ?? '{}'), ...next }, null, 2) +
        '\n'
      if (original === undefined) writeFileSync(file, data, { flag: 'wx' })
      else {
        writeFileSync(tmp, data, { flag: 'wx' })
        renameSync(tmp, file)
      }
      original = data
      this.configured = true
      this.values = values = next
    },
  }
}
