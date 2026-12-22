import path from 'node:path'
import { watch, mapError } from './build.js'
import { watchTypes } from './typecheck.js'
import { World } from './world.js'
import { cache, version } from './setup.js'

// All callers share one queue. Never apply builds concurrently with a tick.
export class Session {
  #world
  #watcher
  #checker
  #desired
  #loaded
  #busy = false
  #timer
  #probe
  #abort = new AbortController()

  constructor({
    entry,
    port,
    gamePort,
    project,
    world,
    tickSpeed,
    id,
    name,
    baseline,
    paused,
  }) {
    this.baseline = baseline
    this.paused = paused
    this.entry = entry
    this.gamePort = gamePort
    this.state = {
      project,
      worldId: id,
      name,
      baseline: baseline?.id,
      tickSpeed,
      ...world,
      version,
      entry: baseline?.entry ?? path.relative(process.cwd(), entry),
      port,
      gamePort,
      started: Date.now(),
      pid: process.pid,
      revision: 0,
      generation: 0,
      bytes: 0,
      running: true,
      remaining: 0,
      speed: 1,
      ready: false,
      api: false,
      enginePid: null,
      stage: 'Starting',
      tick: null,
      memory: '{}',
      console: [],
      events: [],
      samples: [],
      runtime: path.relative(process.cwd(), cache),
    }
  }

  log(component, text) {
    const list = this.state.events
    list.unshift({ component, text, at: Date.now() })
    list.length = Math.min(list.length, 80)
  }

  #report = (stage, pid) => {
    this.state.stage = stage
    if (pid) this.state.enginePid = pid
    this.log('Server', stage)
    console.log(stage)
  }

  snapshot() {
    if (
      this.baseline ||
      !this.#desired ||
      this.state.buildError ||
      !this.state.ready
    )
      throw Error('Wait for a successful live build before saving.')
    return this.#desired
  }

  async start() {
    this.log('CLI', 'Dashboard listening on 127.0.0.1:' + this.state.port)
    if (this.baseline) {
      this.#desired = this.baseline
      this.state.bytes = Buffer.byteLength(this.baseline.code)
      this.state.revision = this.baseline.revision
      this.log('Build', 'Frozen baseline · ' + this.baseline.name)
      return this.reset(this.paused)
    }
    this.#checker = watchTypes(this.entry, (types) => {
      this.state.types = types
      if (types.status === 'error' || types.status === 'unavailable') {
        console.warn(types.message)
        this.log('TypeScript', types.message.split('\n')[0])
      } else if (types.status === 'ok')
        this.log('TypeScript', 'Type check passed')
    })
    this.#watcher = await watch(this.entry, (build) => {
      const s = this.state
      if (build.error) {
        this.#pause()
        s.buildError = build.error
        this.log('Build', 'Build failed. Fix the file and save again.')
        return
      }
      if (this.#desired?.code === build.code && !s.buildError) {
        this.#desired.map = build.map
        return
      }
      s.buildError = null
      this.#desired = { ...build, revision: ++s.revision }
      s.bytes = Buffer.byteLength(build.code)
      this.log(
        'Build',
        'Compiled ' + s.entry + ' → main.js · build ' + s.revision,
      )
      this.#schedule()
    })
    if (this.#abort.signal.aborted) return this.#watcher.dispose()
    await this.reset(this.paused)
  }

  #pause() {
    this.state.running = false
    this.state.remaining = 0
    this.state.target = null
    clearTimeout(this.#timer)
  }

  #fail(err) {
    this.#pause()
    Object.assign(this.state, {
      ready: false,
      stage: 'Engine stopped',
      error: err.message,
      enginePid: null,
      api: false,
    })
    this.log('Server', 'Engine stopped. Check the error and reset to retry.')
  }

  async reset(paused = false) {
    const s = this.state
    if (s.resetting) return
    this.#pause()
    clearInterval(this.#probe)
    const old = this.#world
    this.#world = null
    this.#loaded = null
    Object.assign(s, {
      generation: s.generation + 1,
      resetting: true,
      ready: false,
      running: !paused && !s.buildError,
      error: null,
      stage: 'Preparing runtime',
      folder: null,
      tick: null,
      enginePid: null,
      api: false,
      memory: '{}',
      memoryBytes: 0,
      truncated: false,
      console: [],
      samples: [],
      refreshing: false,
    })
    try {
      await old?.close()
      this.#abort.signal.throwIfAborted()
      this.#world = new World((err) => this.#fail(err))
      const world = this.#world
      this.#loaded = this.#desired
      const frame = await world.start(
        this.#loaded?.code || 'exports.loop = () => {}',
        this.gamePort,
        this.#report,
        s,
      )
      if (this.#world !== world) return
      s.folder = world.folder
      s.ready = true
      s.stage = 'Ready'
      this.log(
        'Server',
        'XXScreeps ' + version + ' ready · ' + s.room + ' · PID ' + s.enginePid,
      )
      this.#accept(frame)
      const probe = async () => {
        let ok = false
        try {
          const res = await fetch(
            'http://127.0.0.1:' + this.gamePort + '/api/version',
            { signal: AbortSignal.timeout(1200) },
          )
          ok = res.ok && (await res.json()).ok === 1
        } catch {}
        if (this.#world !== world || !s.ready || s.api === ok) return
        s.api = ok
        this.log(
          'Client',
          ok
            ? 'Room view available on 127.0.0.1:' + this.gamePort
            : 'Game API unreachable',
        )
      }
      this.#probe = setInterval(probe, 3000)
      await probe()
    } catch (err) {
      this.#fail(err)
    } finally {
      s.resetting = false
      this.#schedule()
    }
  }

  #accept({ tick, memory, memoryBytes, truncated, logs }, elapsed) {
    const s = this.state
    if (tick !== (s.tick ?? -1) + 1)
      throw Error('World clock changed unexpectedly. Please reset.')
    s.tick = tick
    if (s.target != null && tick >= s.target) this.#pause()
    Object.assign(s, { memory, memoryBytes, truncated })
    if (elapsed != null) {
      s.samples.push(+elapsed.toFixed(1))
      s.samples = s.samples.slice(-60)
    }
    for (const row of logs) {
      if (row.error) row.text = mapError(row.text, this.#loaded?.map)
      s.console.push({ tick, ...row })
      if (row.error) {
        s.error = row.text
        this.#pause()
        this.log('Bot', 'Paused on error at tick ' + tick)
      }
    }
    s.console = s.console.slice(-80)
  }

  #schedule(ms = 0) {
    const s = this.state
    clearTimeout(this.#timer)
    if (
      !this.#busy &&
      s.ready &&
      !s.resetting &&
      !s.buildError &&
      (this.#desired !== this.#loaded ||
        s.running ||
        s.remaining ||
        s.target != null)
    ) {
      this.#timer = setTimeout(() => this.#advance(), ms)
    }
  }

  async #advance() {
    const s = this.state,
      world = this.#world
    this.#busy = true
    let delay = 0
    try {
      if (this.#desired !== this.#loaded) {
        const next = this.#desired
        await world.load(next.code, next.revision)
        if (this.#world !== world) return
        this.#loaded = next
        s.error = null
        s.refreshing = true
        this.log(
          'Build',
          'Loaded build ' +
            next.revision +
            '. The next tick refreshes the sandbox.',
        )
      } else {
        const then = performance.now()
        if (s.remaining) s.remaining--
        const frame = await world.tick()
        if (this.#world !== world) return
        const elapsed = performance.now() - then
        this.#accept(frame, elapsed)
        s.refreshing = false
        if (s.running && this.#loaded === this.#desired)
          delay = Math.max(0, s.tickSpeed / s.speed - elapsed)
      }
    } catch (err) {
      if (this.#world === world) this.#fail(err)
    } finally {
      this.#busy = false
      this.#schedule(delay)
    }
  }

  action(command, target) {
    const s = this.state
    if (s.resetting) return false
    if (!s.ready || s.buildError) return false
    if (command === 'pause') this.#pause()
    else if (command === 'until') {
      if (
        !Number.isSafeInteger(target) ||
        target <= s.tick ||
        target > s.tick + 1000000
      )
        throw Error('Choose a future bot tick within the next million ticks.')
      this.#pause()
      s.target = target
    } else if (command === 'run') {
      s.target = null
      s.running = true
      s.remaining = 0
    } else if (command === 'step' || command === 'ten') {
      s.running = false
      s.target = null
      s.remaining += command === 'step' ? 1 : 10
    } else if (['1x', '2x', '4x'].includes(command))
      s.speed = Number(command[0])
    else return false
    if (command !== 'pause') s.error = null
    this.log(
      'CLI',
      {
        until: 'Run to tick ' + target,
        pause: 'Paused',
        run: 'Running',
        step: 'Step one tick',
        ten: 'Advance ten ticks',
      }[command] || 'Speed set to ' + command,
    )
    this.#schedule()
    return true
  }

  async close() {
    this.#pause()
    this.#abort.abort()
    clearInterval(this.#probe)
    const world = this.#world
    this.#world = null
    this.state.ready = false
    await Promise.all([
      this.#checker?.terminate(),
      this.#watcher?.dispose(),
      world?.close(),
    ])
  }
}
