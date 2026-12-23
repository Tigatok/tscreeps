import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { build } from '../cli/build.js'
import { expression, WatchHistory } from '../cli/debug.js'
import { inspect } from '../runtime/debug/inspect.js'

test('debugger captures immutable, bounded values without invoking custom getters', () => {
  let invoked = false
  const v = {
    n: 1,
    nested: [true, undefined, 5n],
    get lazy() {
      invoked = true
      return false
    },
  }
  v.self = v
  const snapshot = inspect(v)
  v.n = 2
  const obj = Object.fromEntries(snapshot.entries)
  assert.equal(obj.n, 1)
  assert.equal(obj.nested.entries[1][1].text, 'undefined')
  assert.equal(obj.nested.entries[2][1].text, '5n')
  assert.equal(obj.self.text, '[Circular]')
  assert.equal(obj.lazy.text, '[Getter]')
  assert.equal(invoked, false)
  const huge = inspect(Array(500).fill('a'.repeat(10000)))
  assert.ok(huge.more)
  assert.ok(JSON.stringify(huge).length <= 16000)
  assert.throws(() => expression(' '))
  assert.throws(() => expression('x'.repeat(1025)))
})
test('watch history drops old ticks and bounds both series and bytes', () => {
  const history = new WatchHistory()
  for (let tick = 0; tick <= 500; tick++)
    history.add({ tick, rows: [{ name: 'n', value: tick }] })
  assert.equal(history.first, 1)
  assert.equal(history.read(0), undefined)
  assert.equal(history.read(60).series[0].length, 40)
  assert.equal(history.read(60).series[0].at(-1), 60)
  for (let tick = 501; tick < 701; tick++)
    history.add({ tick, rows: [{ name: 's', value: 'x'.repeat(26000) }] })
  assert.ok(history.first > 501)
  assert.equal(history.read(700).tick, 700)
})
test('a standalone bot runs probes as no-ops without a global debugger', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'tscreeps-debug-build-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const entry = path.join(dir, 'bot.ts')
  await writeFile(
    entry,
    'export function loop(){debug.watch({n:1});debug.pauseIf(true);return 42}',
  )
  const { code } = await build(entry)
  const output = {}
  Function('module', code)(output)
  assert.equal(output.exports.loop(), 42)
})
