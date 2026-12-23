import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { get } from 'node:http'
import { root } from '../cli/setup.js'
import path from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import test from 'node:test'
import { promisify } from 'node:util'
import { serve } from '../cli/server.js'

async function fixture(t) {
  const dir = await mkdtemp(path.join(root, 'test', 'tscreeps-live-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(
    path.join(dir, 'tsconfig.json'),
    JSON.stringify({
      extends: '../../tsconfig.json',
      include: [
        'bot.ts',
        'extra.d.ts',
        '../../src/globals.d.ts',
        '../../src/debug.d.ts',
      ],
    }),
  )
  await writeFile(path.join(dir, 'extra.d.ts'), 'interface Memory {n?: number}')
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
    'export function loop(){\nif(Game.time===2)throw new Error("intentional failure")\n}',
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
    assert.match(result.error, /bot\.ts:2:\d+/)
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
  const until = async (predicate, previousError) => {
    const end = Date.now() + 45000
    do {
      const s = await state()
      if (predicate(s)) return s
      if (s.error && s.error !== previousError) assert.fail(s.error)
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
  const initial = await until(
    (s) => s.api && s.ready && s.tick >= 1 && s.types?.status === 'ok',
  )
  const cli = async (cmd) =>
    JSON.parse(
      (
        await promisify(execFile)(process.execPath, [
          'index.js',
          cmd,
          '--port',
          String(initial.port),
          '--json',
        ])
      ).stdout,
    )
  assert.equal((await cli('status')).sessions[0].enginePid, initial.enginePid)
  const other = path.dirname(entry)
  const controlFile = path.join(
    other,
    '.tscreeps',
    'dev-' + initial.port + '.json',
  )
  await mkdir(path.dirname(controlFile))
  await writeFile(controlFile, JSON.stringify({ id: 'stale' }))
  const foreign = await promisify(execFile)(
    process.execPath,
    [path.join(root, 'index.js'), 'status', '--json'],
    { cwd: other },
  )
  assert.deepEqual(JSON.parse(foreign.stdout).sessions, [])
  assert.equal(
    (
      await fetch(origin + '/control/stop', {
        method: 'POST',
        headers: {
          origin,
          'x-tscreeps': '1',
          'x-tscreeps-session': 'wrong-id',
        },
      })
    ).status,
    409,
  )
  assert.equal((await send('stop', origin, 'https://example.com')).status, 403)
  const extra = path.join(path.dirname(entry), 'extra.d.ts')
  await writeFile(extra, 'interface Memory {n?: string}')
  const invalid = await until((s) => s.types?.status === 'error')
  assert.match(invalid.types.message, /bot\.ts:1:\d+ TS\d+/)
  assert.ok(invalid.running)
  assert.equal(invalid.revision, initial.revision)
  await writeFile(extra, 'interface Memory {n?: number}')
  await until((s) => s.types?.status === 'ok')
  const roomURL =
    'http://127.0.0.1:' + initial.gamePort + '/room/' + initial.room
  const room = await fetch(roomURL)
  assert.equal(room.status, 200)
  const shortcuts = await (await fetch(origin + '/shortcuts.js')).text()
  assert.match(shortcuts, /tscreepsShortcut/)
  assert.ok(!(await room.text()).includes(shortcuts))
  const embedded = await fetch(roomURL + '?tscreeps=1')
  assert.ok((await embedded.text()).includes(shortcuts))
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
  await writeFile(
    entry,
    'export function loop(){\n  throw new Error("mapped")\n}',
  )
  await until((s) => s.revision > changed.revision && s.refreshing)
  await control('ten')
  const failure = await until((s) => s.error?.includes('mapped'))
  assert.match(failure.error, /bot\.ts:2:9/)
  assert.match(failure.console.at(-1).text, /bot\.ts:2:9/)
  assert.ok(!failure.running)
  await writeFile(entry, 'export function loop(){Memory.n=(Memory.n??0)+100}')
  await until((s) => s.refreshing && !s.error, failure.error)
  assert.ok((await cli('restart')).ok)
  const fresh = await until(
    (s) => s.generation > changed.generation && s.api && !s.resetting,
  )
  assert.notEqual(fresh.folder, initial.folder)
  assert.ok(!existsSync(initial.folder))
  assert.equal(JSON.parse(fresh.memory).n, (fresh.tick + 1) * 100)
  await control('4x')
  assert.equal((await state()).speed, 4)
  assert.notEqual(fresh.enginePid, initial.enginePid)
  assert.ok((await cli('stop')).ok)
  assert.ok(!existsSync(fresh.folder))
  assert.ok(!existsSync('.tscreeps/dev-' + initial.port + '.json'))
  assert.deepEqual((await cli('status')).sessions, [])
})

async function freePort() {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port
  await new Promise((resolve) => server.close(resolve))
  return port
}

test(
  'terminal Ctrl+C through pnpm releases both ports and removes the world',
  { skip: process.platform === 'win32', timeout: 90000 },
  async (t) => {
    const entry = await fixture(t)
    const port = await freePort()
    let game = await freePort()
    while (game === port) game = await freePort()
    // Own a new POSIX process group to reproduce the signal sent by a terminal.
    const proc = spawn(
      'pnpm',
      [
        'dev',
        '--no-open',
        '--entry',
        entry,
        '--port',
        String(port),
        '--game-port',
        String(game),
      ],
      { detached: true, stdio: ['ignore', 'pipe', 'pipe'] },
    )
    let diagnostics = ''
    for (const stream of [proc.stdout, proc.stderr])
      stream.on('data', (b) => (diagnostics += b))
    const closed = once(proc, 'close')
    t.after(() => {
      if (proc.pid && proc.exitCode === null && proc.signalCode === null)
        proc.kill('SIGTERM')
    })
    const end = Date.now() + 60000
    let state
    while (Date.now() < end && proc.exitCode === null) {
      try {
        const s = await (
          await fetch('http://127.0.0.1:' + port + '/state', {
            signal: AbortSignal.timeout(1500),
          })
        ).json()
        if (s.ready && s.entry === path.relative(process.cwd(), entry)) {
          state = s
          break
        }
      } catch {}
      await wait(100)
    }
    assert.ok(state?.folder, diagnostics)
    process.kill(-proc.pid, 'SIGINT')
    await closed
    assert.ok(!existsSync(state.folder), diagnostics)
    assert.ok(!existsSync('.tscreeps/dev-' + port + '.json'), diagnostics)
    for (const p of [port, game]) {
      const probe = createServer().listen(p, '127.0.0.1')
      await once(probe, 'listening')
      probe.close()
    }
  },
)

test(
  'pick a room, save a baseline and compare independent worlds at one tick',
  { timeout: 150000 },
  async (t) => {
    const entry = await fixture(t)
    const dir = path.dirname(entry)
    const options = {
      entry,
      dir,
      project: 'experiments',
      port: 0,
      gamePort: 0,
      interactive: true,
      autoOpen: false,
    }
    let server = await serve(options)
    t.after(async () => server.stop())
    const base = () => 'http://127.0.0.1:' + server.session.info.port
    const get = async (id) =>
      (
        await fetch(base() + '/state', {
          headers: id ? { 'X-TScreeps-World': id } : {},
        })
      ).json()
    const send = async (action, body = {}, id) => {
      const headers = {
        origin: base(),
        'X-TScreeps': '1',
        'X-TScreeps-Session': server.session.info.id,
      }
      if (id) headers['X-TScreeps-World'] = id
      return fetch(base() + '/control/' + action, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      })
    }
    const command = async (...args) => {
      const response = await send(...args)
      const text = await response.text()
      assert.ok(response.ok, args[0] + ': ' + text)
      return text ? JSON.parse(text) : {}
    }
    const until = async (id, predicate) => {
      for (let i = 0; i < 400; i++) {
        const s = await get(id)
        assert.ok(!s.error, s.error)
        if (predicate(s)) return s
        await wait(50)
      }
      assert.fail('World failed to reach the expected state')
    }
    const initial = await get()
    assert.ok(initial.firstRun)
    assert.equal(initial.worlds.length, 0)
    const map = await (await fetch(base() + '/atlas')).json()
    assert.equal(map.W2N2.length, 50)
    assert.equal(map.W0N0, undefined)
    const blocked = { room: 'W2N1', spawn: { x: 25, y: 25 } }
    assert.equal((await send('settings', { world: blocked })).status, 400)
    assert.ok(!existsSync(path.join(dir, 'tscreeps.json')))
    const world = { room: 'W2N2', spawn: { x: 25, y: 25 } }
    const { worldId: a } = await command('settings', {
      entry: 'bot.ts',
      world,
      tickSpeed: 300,
    })
    await command('pause', {}, a)
    assert.equal((await get(a)).room, world.room)
    assert.equal((await send('reset', { world: blocked }, a)).status, 400)
    const { version } = await command('save', { name: 'First' }, a)
    assert.equal(
      (await send('new', { version: '../../outside' }, a)).status,
      400,
    )
    assert.equal((await send('until', { target: -1 }, a)).status, 400)
    await command('settings', {
      entry: 'bot.ts',
      world: { ...world, room: 'W1N1' },
    })
    assert.equal((await get(a)).room, world.room)
    assert.equal((await get(a)).tickSpeed, 300)
    await writeFile(entry, 'export function loop(){Memory.n=(Memory.n??0)+2}')
    await until(a, (s) => s.revision >= 2 && s.refreshing)
    await command('reset', { paused: true }, a)
    const { worldId: b } = await command('new', { version }, a)
    const live = await get(a),
      frozen = await get(b)
    assert.equal(live.tick, 0)
    assert.equal(frozen.tick, 0)
    assert.equal(frozen.room, world.room)
    assert.deepEqual(frozen.spawn, live.spawn)
    await command('pin', { expr: 'Memory.n', generation: live.generation }, a)
    assert.deepEqual((await get(a)).pins, ['Memory.n'])
    assert.deepEqual((await get(b)).pins, [])
    assert.notEqual(live.enginePid, frozen.enginePid)
    assert.notEqual(live.gamePort, frozen.gamePort)
    assert.notEqual(live.folder, frozen.folder)
    assert.equal(frozen.worlds.length, 2)
    assert.equal(frozen.versions[0].code, undefined)
    assert.equal((await send('save', { name: 'nested' }, b)).status, 400)
    await Promise.all([a, b].map((id) => command('until', { target: 20 }, id)))
    for (const [id, n] of [
      [a, 42],
      [b, 21],
    ]) {
      const state = await until(id, (s) => s.tick === 20)
      assert.equal(state.target, null)
      assert.equal(JSON.parse(state.memory).n, n)
    }
    await command('close', {}, a)
    assert.equal((await send('step', {}, a)).status, 409)
    assert.ok(!existsSync(live.folder))
    assert.equal((await get(b)).tick, 20)
    assert.equal((await get(b)).watchCount, 0)
    await server.stop()
    assert.ok(!existsSync(frozen.folder))
    server = await serve(options)
    const next = await get()
    assert.equal(next.firstRun, false)
    assert.equal(next.room, 'W1N1')
    assert.equal(next.versions[0].id, version)
    await command('close', {}, next.worldId)
    assert.equal((await get()).worlds.length, 0)
    const restored = await command('new', { version })
    const saved = await get(restored.worldId)
    assert.equal(saved.room, world.room)
    assert.equal(JSON.parse(saved.memory).n, 1)
  },
)

test(
  'debugger captures exact locals, isolated console results and conditional pauses',
  { timeout: 120000 },
  async (t) => {
    const entry = await fixture(t)
    const dir = path.dirname(entry)
    await writeFile(
      entry,
      `export function loop(){
  const n=Game.time+3
  const before={n}
  debug.watch({n,before})
  debug.watch("group",{items:[before]})
  before.n=-1
  Memory.n=n
  debug.pauseIf(Game.time===0 || Game.time===8, "At the checkpoint")
}`,
    )
    const { session, stop } = await serve({
      entry,
      dir,
      project: 'test',
      port: 0,
      gamePort: 0,
      autoOpen: false,
    })
    t.after(stop)
    const s = session.state
    const origin = 'http://127.0.0.1:' + s.port
    const headers = {
      origin,
      'X-TScreeps': '1',
      'X-TScreeps-Session': s.id,
      'X-TScreeps-World': s.worldId,
    }
    const post = (action, body = {}, custom = {}) =>
      fetch(origin + '/control/' + action, {
        method: 'POST',
        headers: { ...headers, ...custom },
        body: JSON.stringify({ generation: s.generation, ...body }),
      })
    const send = async (...args) => {
      const r = await post(...args)
      assert.equal(r.status, 204, await r.text())
    }
    const read = async (tick) => {
      const r = await fetch(
        origin + '/watches?generation=' + s.generation + '&tick=' + tick,
        { headers },
      )
      assert.equal(r.status, 200)
      return r.json()
    }
    const waitTick = async (tick) => {
      for (let i = 0; i < 400; i++) {
        const current = session.state
        assert.ok(!current.error, current.error)
        if (current.tick === tick) return current
        await wait(25)
      }
      assert.fail('Did not reach ' + tick + ', current ' + session.state.tick)
    }
    assert.equal(s.tick, 0)
    assert.equal(s.running, false)
    assert.equal(s.pausedBy.reason, 'At the checkpoint')
    assert.match(s.pausedBy.at, /bot\.ts:8:/)
    assert.equal(JSON.parse(s.memory).n, 3)
    const initial = await read(0)
    assert.equal(
      initial.rows.find((r) => r.name === 'before').value.entries[0][1],
      3,
    )
    assert.equal(
      initial.rows.find((r) => r.name === 'group').value.entries[0][1]
        .entries[0][1].entries[0][1],
      3,
    )
    const expr =
      '({time:Game.time, n:Memory.n, local:typeof n, room:Game.spawns.Spawn1.pos})'
    for (const custom of [
      { 'X-TScreeps-World': '' },
      { 'X-TScreeps-Session': '' },
      { 'X-TScreeps-World': 'stale' },
    ])
      assert.equal(
        (await post('eval', { expr, step: true }, custom)).status,
        409,
      )
    assert.equal(
      (
        await post(
          'eval',
          { expr, step: true },
          { origin: 'https://example.com' },
        )
      ).status,
      403,
    )
    assert.equal((await post('eval', { expr })).status, 409)
    assert.equal((await post('eval', { expr: '', step: true })).status, 400)
    await send('pin', { expr: 'Memory.n' })
    assert.equal(session.state.tick, 0)
    await send('eval', { expr, step: true })
    const next = await waitTick(1)
    assert.equal(next.running, false)
    const result = Object.fromEntries(next.console.at(-1).value.entries)
    assert.equal(result.time, 1)
    assert.equal(result.n, 4)
    assert.equal(result.local, 'undefined')
    assert.equal(result.room.label, 'RoomPosition')
    assert.equal(next.console.at(-1).tick, 1)
    await send('eval', { expr: 'missing.value', step: true })
    const failed = await waitTick(2)
    assert.match(failed.console.at(-1).failure, /missing/)
    assert.equal(failed.error, null)
    await send('eval', { expr: 'typeof process', step: true })
    assert.equal((await waitTick(3)).console.at(-1).value, 'undefined')
    await send('until', { target: 30 })
    const checkpoint = await waitTick(8)
    assert.equal(checkpoint.target, null)
    assert.equal(checkpoint.pausedBy.tick, 8)
    assert.equal(checkpoint.remaining, 0)
    const past = await read(1)
    assert.equal(past.rows.find((r) => r.pin).value, 4)
    assert.equal(past.rows.find((r) => r.name === 'n').value, 4)
    assert.equal(session.state.tick, 8)
    await send('unpin', { expr: 'Memory.n' })
    await send('run')
    await send('eval', { expr: 'Game.time' })
    await waitTick(10)
    await send('pause')
    assert.ok(
      session.state.console.find(
        (r) => r.expr === 'Game.time' && r.value === r.tick,
      ),
    )
    assert.equal(
      (await read(10)).rows.some((r) => r.pin),
      false,
    )
    await send('reset', { paused: true })
    assert.equal((await post('eval', { expr, step: true })).status, 409)
    assert.deepEqual(session.state.commands, [])
    assert.equal(session.state.historyStart, 0)
    assert.equal(session.state.console.length, 0)
  },
)
