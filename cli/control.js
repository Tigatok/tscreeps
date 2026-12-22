import { randomUUID } from 'node:crypto'
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'

const directory = path.resolve('.tscreeps')
const registryFile = (port) => path.join(directory, 'dev-' + port + '.json')

// Port numbers and PIDs can be reused. Only control the exact session a
// project started. Never send OS signals based on a saved PID.
function recorded(port) {
  try {
    return JSON.parse(readFileSync(registryFile(port), 'utf8')).id
  } catch {
    return null
  }
}

export function register(state) {
  const { port } = state
  const id = (state.id = randomUUID())
  const file = registryFile(port)
  mkdirSync(directory, { recursive: true })
  const temp = file + '.' + id
  writeFileSync(temp, JSON.stringify({ id }), { flag: 'wx', mode: 0o600 })
  renameSync(temp, file)
  return () => {
    if (recorded(port) === id) rmSync(file, { force: true })
  }
}

function ports() {
  try {
    return readdirSync(directory).flatMap((name) => {
      const m = /^dev-(\d{4,5})\.json$/.exec(name)
      return m && Number(m[1]) >= 1024 && Number(m[1]) <= 65535
        ? [Number(m[1])]
        : []
    })
  } catch (err) {
    if (err.code === 'ENOENT') return []
    throw err
  }
}

async function inspect(port) {
  const id = recorded(port)
  if (!id) return
  const url = 'http://127.0.0.1:' + port
  try {
    const res = await fetch(url + '/state', {
      redirect: 'error',
      signal: AbortSignal.timeout(2000),
    })
    if (!res.ok) return
    const s = await res.json()
    if (s.id !== id || s.port !== port) return
    return {
      id,
      url,
      port,
      gamePort: s.gamePort,
      project: s.project,
      pid: s.pid,
      enginePid: s.enginePid,
      entry: s.entry,
      tick: s.tick,
      status:
        s.error || s.buildError
          ? 'error'
          : !s.ready
            ? 'starting'
            : s.running
              ? 'running'
              : 'paused',
      types: s.types?.status,
    }
  } catch {
    return undefined
  }
}

export async function manage(cmd, port, json) {
  const targets = port ? [port] : ports()
  const sessions = (await Promise.all(targets.map(inspect))).filter(Boolean)
  const print = (data, text) => console.log(json ? JSON.stringify(data) : text)
  if (cmd === 'status') {
    return print(
      { sessions },
      sessions
        .map(
          (s) =>
            s.project +
            ' · ' +
            s.status +
            ' · tick ' +
            (s.tick ?? '—') +
            ' · TypeScript ' +
            (s.types ?? 'pending') +
            '\n  Dashboard ' +
            s.url +
            ' (PID ' +
            s.pid +
            ')\n  XXScreeps http://127.0.0.1:' +
            s.gamePort +
            ' (PID ' +
            (s.enginePid ?? '—') +
            ')\n  Watching ' +
            s.entry,
        )
        .join('\n') || 'No active dashboard found for this project.',
    )
  }
  if (sessions.length !== 1)
    throw Error(
      sessions.length
        ? 'Multiple worlds are running. Select one with --port.'
        : 'No active dashboard found for this project. Run pnpm dev first.',
    )
  const s = sessions[0]
  const res = await fetch(
    s.url + '/control/' + (cmd === 'restart' ? 'reset' : 'stop'),
    {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(150000),
      headers: { origin: s.url, 'X-TScreeps': '1', 'X-TScreeps-Session': s.id },
    },
  )
  if (!res.ok)
    throw Error(
      'Could not ' +
        cmd +
        ' the session (' +
        res.status +
        '). Check status and try again.',
    )
  print(
    { ok: true, command: cmd, port: s.port },
    cmd === 'stop'
      ? 'Stopped ' + s.url
      : 'Restarted XXScreeps with a fresh world at ' + s.url,
  )
}
