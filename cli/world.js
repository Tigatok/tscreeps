import { fork } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { copyFile, cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { cache, command, engineNode, runtime } from './setup.js'
import { defaultWorld, validateWorld } from './settings.js'

const timeout = 45_000

// One isolated directory and child per run. The upstream import command can wipe
// a database, so never inherit a caller's working directory or server config.
export class World {
  #stopped = false
  #waiting
  #abort = new AbortController()
  #child
  #dir
  #closing

  constructor(onExit = () => {}) {
    this.onExit = onExit
  }

  get folder() {
    return this.#dir && path.relative(process.cwd(), this.#dir)
  }

  #preparing
  start(code, port, report, setup = defaultWorld) {
    this.#abort.signal.throwIfAborted()
    return (this.#preparing = this.#start(
      code,
      port,
      report,
      validateWorld(setup),
    ))
  }

  async #start(code, port, report, { room, spawn }) {
    const node = engineNode()
    const signal = this.#abort.signal
    const dir = (this.#dir = await mkdtemp(path.join(cache, 'world-')))
    const modules = path.join(cache, 'node_modules')
    const config = {
      backend: {
        bind: '127.0.0.1:' + (port || 0),
        secret: randomUUID(),
        allowGuestAccess: true,
      },
      // Share the stores between worker threads only. Avoid OS socket path limits.
      database: { data: './screeps/db', pubsub: 'local://db' },
      shards: [
        {
          name: 'shard0',
          data: './screeps/shard0',
          pubsub: 'local://shard0',
          scratch: 'local://scratch',
        },
      ],
      game: { tickSpeed: 250 },
      processor: { concurrency: 1 },
      runner: { concurrency: 1, sandbox: 'isolated' },
      mods: [
        'xxscreeps/mods/classic',
        'xxscreeps/mods/backend/cookie',
        'xxscreeps/mods/backend/password',
        ...(port
          ? ['xxscreeps-mod-client', './visuals/index.js', './debug/index.js']
          : []),
      ],
    }
    await mkdir(path.join(dir, 'bot'))
    await Promise.all([
      copyFile(path.join(runtime, 'bridge.mjs'), path.join(dir, 'bridge.mjs')),
      writeFile(
        path.join(dir, 'package.json'),
        '{"private":true,"type":"module"}',
      ),
      port &&
        cp(path.join(runtime, 'debug'), path.join(dir, 'debug'), {
          recursive: true,
        }),
      cp(path.join(runtime, 'visuals'), path.join(dir, 'visuals'), {
        recursive: true,
      }),
      writeFile(path.join(dir, '.screepsrc.yaml'), JSON.stringify(config)),
      writeFile(path.join(dir, 'bot/main.js'), code),
    ])
    // The child only needs local paths. Keep the user's credentials out of it.
    const env = Object.fromEntries(
      ['PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'SystemRoot', 'USERPROFILE']
        .filter((k) => process.env[k])
        .map((k) => [k, process.env[k]]),
    )
    const xx = (...args) =>
      command(
        node,
        [
          '--no-node-snapshot',
          path.join(modules, 'xxscreeps/xxscreeps.js'),
          ...args,
        ],
        { cwd: dir, env, signal, timeout },
      )
    report('Seeding the local world')
    await xx('import', '--dont-overwrite')
    report('Placing Spawn1 in ' + room)
    await xx(
      'manage',
      'bot',
      'add',
      'Local',
      'bot',
      '--spawn',
      room,
      spawn.x + ',' + spawn.y,
    )
    signal.throwIfAborted()
    const child = (this.#child = fork(
      path.join(dir, 'bridge.mjs'),
      port ? ['start'] : ['start', '--no-backend'],
      {
        execPath: node,
        execArgv: ['--no-node-snapshot'],
        cwd: dir,
        env,
        silent: true,
      },
    ))
    report('Starting the XXScreeps engine', child.pid)
    this.exited = new Promise((resolve) => child.once('close', resolve))
    let diagnostics = ''
    const append = (chunk) => {
      if (process.env.TSCREEPS_DEBUG) process.stderr.write(chunk)
      diagnostics = (diagnostics + chunk).slice(-2400)
    }
    child.stdout.on('data', append)
    child.stderr.on('data', append)
    child.on('error', (err) => append(err.message))
    child.on('close', () => {
      const err = Error(diagnostics.trim() || 'Engine stopped')
      this.#waiting?.reject(err)
      if (!this.#stopped) this.onExit(err)
    })
    child.on('message', (message) => this.#waiting?.resolve(message))
    return this.#exchange()
  }

  #exchange(message) {
    if (this.#stopped || !this.#child?.connected)
      throw Error('World is offline')
    if (this.#waiting) throw Error('Engine is busy')
    return new Promise((resolve, reject) => {
      const clear = () => {
        clearTimeout(timer)
        this.#waiting = null
      }
      const timer = setTimeout(() => {
        clear()
        reject(Error('No response from XXScreeps. Reset the world to retry.'))
        this.#child.kill('SIGKILL')
      }, timeout)
      this.#waiting = {
        resolve: (value) => {
          clear()
          resolve(value)
        },
        reject: (err) => {
          clear()
          reject(err)
        },
      }
      if (message)
        this.#child.send(message, (err) => {
          if (err) this.#waiting?.reject(err)
        })
    })
  }

  tick(expressions) {
    return this.#exchange({ type: 'tick', expressions })
  }
  load(code, revision) {
    return this.#exchange({ type: 'code', code, revision })
  }

  close() {
    this.#stopped = true
    this.#abort.abort()
    return (this.#closing ??= this.#cleanup())
  }

  async #cleanup() {
    if (
      this.#child &&
      this.#child.exitCode === null &&
      this.#child.signalCode === null
    ) {
      this.#child.kill('SIGINT')
      const timer = setTimeout(() => this.#child.kill('SIGKILL'), 3000)
      await this.exited
      clearTimeout(timer)
    }
    await this.#preparing?.catch(() => {})
    if (this.#dir)
      await rm(this.#dir, { recursive: true, force: true, maxRetries: 3 })
  }
}
