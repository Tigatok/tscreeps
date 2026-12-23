import { randomUUID } from 'node:crypto'
import { Session } from './session.js'
import { ensureEngine, version } from './setup.js'
import { atlas, validateWorld } from './settings.js'
import { versions } from './versions.js'

export class Workspace {
  #sessions = new Map()
  #abort = new AbortController()
  #pending = new Set()
  #editing = false
  constructor({
    entry,
    port,
    gamePort,
    project,
    config,
    interactive,
    freePort,
    dir,
  }) {
    Object.assign(this, { entry, config, freePort, dir })
    this.interactive = interactive
    this.firstRun = !!interactive && !config.configured
    this.info = {
      port,
      gamePort,
      project,
      version,
      pid: process.pid,
      entry,
      started: Date.now(),
      stage: 'Preparing runtime',
      ready: false,
      running: false,
      tick: null,
      speed: 1,
      memory: '{}',
      events: [],
      samples: [],
      console: [],
    }
  }
  get state() {
    return this.view()
  }

  view(id) {
    const all = [...this.#sessions.values()]
    const current = this.#sessions.get(id) ?? all[0]
    const worlds = all.map(({ state: s }) => ({
      id: s.worldId,
      name: s.name,
      baseline: s.baseline,
      gamePort: s.gamePort,
      enginePid: s.enginePid,
      room: s.room,
      tick: s.tick,
      running: s.running || s.target != null || !!s.remaining,
      ready: s.ready,
      error: !!(s.error || s.buildError),
    }))
    return {
      ...this.info,
      ...current?.state,
      worlds,
      settings: this.config.values,
      versions: this.library?.list ?? [],
      firstRun: this.firstRun,
      prepared: this.prepared,
    }
  }

  async start() {
    this.library = await versions(this.dir)
    await ensureEngine((stage) => {
      this.info.stage = stage
      console.log(stage)
    }, this.#abort.signal)
    this.#abort.signal.throwIfAborted()
    atlas()
    this.prepared = true
    this.info.stage = 'Choose a starting room'
    if (!this.firstRun) {
      try {
        await this.launch({ world: this.config.values.world, paused: false })
      } catch (err) {
        if (this.#abort.signal.aborted || !this.interactive) throw err
        this.info.error = err.message
        this.firstRun = true
        console.error(err.message)
      }
    }
  }

  async launch({ world, version, paused = true, name }) {
    if (typeof paused !== 'boolean') throw Error('Invalid pause setting.')
    const baseline = version ? await this.library.load(version) : null
    const setup = validateWorld(
      world ?? baseline?.world ?? this.config.values.world,
    )
    const all = [...this.#sessions.values()]
    const gamePort = all.some((s) => s.gamePort === this.info.gamePort)
      ? await this.freePort()
      : this.info.gamePort
    const id = randomUUID()
    if (typeof name === 'string' && /[\x00-\x1f]/.test(name))
      throw Error('Invalid world name.')
    if (typeof name !== 'string' || !name.trim())
      name = baseline?.name ?? 'Development'
    if (name.length > 60) throw Error('World names can be up to 60 characters.')
    let label = name.trim()
    for (let i = 2; all.some((s) => s.state.name === label); i++)
      label = name.trim() + ' ' + i
    const session = new Session({
      ...this.info,
      entry: this.entry,
      gamePort,
      id,
      name: label,
      baseline,
      world: setup,
      tickSpeed: this.config.values.tickSpeed,
      paused,
    })
    this.#abort.signal.throwIfAborted()
    this.#sessions.set(id, session)
    this.info.error = null
    try {
      await session.start()
      return { worldId: id }
    } catch (err) {
      this.#sessions.delete(id)
      await session.close()
      throw err
    }
  }

  history(id, generation, tick) {
    const session = this.#sessions.get(id)
    if (session && session.state.generation === generation)
      return session.history.read(tick)
  }

  // Serialize changes to the project and world list. Per-world tick controls
  // remain available while another engine starts.
  async control(command, id, body) {
    const session = id
      ? this.#sessions.get(id)
      : this.#sessions.values().next().value
    if (id && !session) return false
    if (!this.prepared || this.#abort.signal.aborted) return false
    if (['eval', 'pin', 'unpin'].includes(command))
      return !!id && session.debug(command, body)
    if (!['settings', 'new', 'save', 'close', 'reset'].includes(command))
      return session?.action(command, body.target) ?? false
    const edit = command !== 'reset'
    if (edit && this.#editing) return false
    if (edit) this.#editing = true
    const work = this.#change(command, session, body)
    this.#pending.add(work)
    try {
      return await work
    } finally {
      this.#pending.delete(work)
      if (edit) this.#editing = false
    }
  }

  async #change(command, session, body) {
    if (command === 'settings') {
      this.config.save(body)
      if (this.firstRun) {
        this.firstRun = false
        return this.launch({ world: this.config.values.world, paused: false })
      }
      return true
    }
    if (this.firstRun) return false
    if (command === 'new') return this.launch(body)
    if (!session || session.state.resetting) return false
    if (command === 'save') {
      const meta = await this.library.save(
        body.name,
        session.snapshot(),
        session.state,
        this.config.values.git,
      )
      return { version: meta.id }
    }
    if (command === 'close') {
      this.#sessions.delete(session.state.worldId)
      await session.close()
      return true
    }
    if (command === 'reset') {
      if (body.paused !== undefined && typeof body.paused !== 'boolean')
        return false
      if (body.world) Object.assign(session.state, validateWorld(body.world))
      await session.reset(body.paused)
      if (!session.state.ready)
        throw Error(session.state.error ?? 'Reset failed.')
      return true
    }
    return false
  }

  async close() {
    this.#abort.abort()
    await Promise.allSettled(
      [...this.#sessions.values()]
        .map((s) => s.close())
        .concat([...this.#pending]),
    )
    this.#sessions.clear()
  }
}
