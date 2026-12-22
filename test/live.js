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
      include: ['bot.ts', 'extra.d.ts', '../../src/globals.d.ts'],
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
