import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { get } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import test from 'node:test'
import { promisify } from 'node:util'
import { serve } from '../cli/server.js'

async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'tscreeps-live-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const entry = path.join(dir, 'bot.ts')
  await writeFile(
    entry,
    'export function loop(){Memory.n=(Memory.n??0)+1; console.log("hello")}',
  )
  return entry
}
test('a headless run stops at the failing bot tick and reports JSON', async (t) => {
  const entry = await fixture(t)
  await writeFile(
    entry,
    'export function loop(){if(Game.time===2)throw new Error("intentional failure")}',
  )
  const run = promisify(execFile)(process.execPath, [
    'index.js',
    'test',
    '--entry',
    entry,
    '--ticks',
    '5',
    '--json',
  ])
  await assert.rejects(run, (err) => {
    const result = JSON.parse(err.stdout)
    assert.equal(err.code, 1)
    assert.equal(result.ok, false)
    assert.equal(result.tick, 2)
    assert.equal(result.ticks, 3)
    assert.match(result.error, /intentional failure/)
    return true
  })
})
test('a real dashboard can pause, step, reload, recover and reset an isolated world', async (t) => {
  const entry = await fixture(t)
  const { session, stop } = await serve({
    entry,
    port: 0,
    gamePort: 0,
    project: 'test',
    autoOpen: false,
  })
  t.after(stop)
  const origin = 'http://127.0.0.1:' + session.state.port
  const localhost = 'http://localhost:' + session.state.port
  const state = async () => (await fetch(origin + '/state')).json()
  const until = async (predicate) => {
    const end = Date.now() + 45000
    do {
      const s = await state()
      if (predicate(s)) return s
      if (s.error) assert.fail(s.error)
      await wait(40)
    } while (Date.now() < end)
    assert.fail(
      'Timed out waiting for the dashboard: ' +
        JSON.stringify(await state()).slice(0, 650),
    )
  }
  const send = (command, target = origin, from = target) =>
    fetch(target + '/control/' + command, {
      method: 'POST',
      headers: { origin: from, 'X-TScreeps': '1' },
    })
  const control = async (cmd) =>
    assert.equal((await send(cmd)).status, 204, cmd)
  for (const base of [origin, localhost]) {
    assert.equal((await fetch(base + '/')).status, 200)
    assert.equal((await (await fetch(base + '/state')).json()).pid, process.pid)
  }
  // Connect to our own socket with a different Host header.
  for (const host of ['example.com:' + session.state.port, 'localhost:1']) {
    const status = await new Promise((resolve, reject) => {
      get(origin + '/state', { headers: { host } }, (res) => {
        res.resume()
        resolve(res.statusCode)
      }).on('error', reject)
    })
    assert.equal(status, 403)
  }
  assert.equal((await send('pause', origin, 'https://example.com')).status, 403)
  assert.equal((await send('pause', origin, localhost)).status, 403)
  assert.equal((await send('pause', localhost, origin)).status, 403)
  assert.equal((await fetch(origin + '/.screepsrc.yaml')).status, 404)
  const initial = await until((s) => s.api && s.ready && s.tick >= 1)
  assert.equal(
    (
      await fetch(
        'http://127.0.0.1:' + initial.gamePort + '/room/' + initial.room,
      )
    ).status,
    200,
  )
  assert.equal((await send('pause', localhost)).status, 204)
  await wait(120)
  const paused = await state()
  assert.ok(!paused.running)
  assert.match(paused.console[0].text, /hello/)
  assert.ok(existsSync(paused.folder))
  await control('step')
  await until((s) => s.tick === paused.tick + 1)
  await control('ten')
  const stepped = await until((s) => s.tick === paused.tick + 11)
  assert.equal(JSON.parse(stepped.memory).n, stepped.tick + 1)
  await writeFile(entry, 'export function loop(')
  await until((s) => s.buildError)
  assert.equal((await send('run')).status, 409)
  await writeFile(entry, 'export function loop(){Memory.n=(Memory.n??0)+100}')
  const loaded = await until((s) => s.refreshing && !s.buildError)
  assert.equal(loaded.tick, stepped.tick)
  assert.equal(loaded.enginePid, initial.enginePid)
  await control('step')
  const refresh = await until((s) => s.tick === stepped.tick + 1)
  assert.equal(refresh.memory, stepped.memory)
  await control('step')
  const changed = await until((s) => s.tick === stepped.tick + 2)
  assert.equal(JSON.parse(changed.memory).n, JSON.parse(stepped.memory).n + 100)
  await control('reset')
  const fresh = await until(
    (s) => s.generation > changed.generation && s.api && !s.resetting,
  )
  assert.notEqual(fresh.folder, initial.folder)
  assert.ok(!existsSync(initial.folder))
  assert.equal(JSON.parse(fresh.memory).n, (fresh.tick + 1) * 100)
  await control('4x')
  assert.equal((await state()).speed, 4)
  await stop()
  assert.ok(!existsSync(fresh.folder))
})
