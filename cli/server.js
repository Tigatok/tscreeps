import http from 'node:http'
import { createServer } from 'node:net'
import { spawn } from 'node:child_process'
import path from 'node:path'
import { readFileSync } from 'node:fs'
import { root } from './setup.js'
import { Workspace } from './workspace.js'
import { preferences, atlas } from './settings.js'
import { register } from './control.js'

const host = '127.0.0.1'
async function listen(server, port) {
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, resolve)
  })
  return server.address().port
}
function open(url) {
  const [cmd, args] =
    process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
        : ['xdg-open', [url]]
  const child = spawn(cmd, args, { stdio: 'ignore', detached: true })
  child.once('error', () =>
    console.warn('Visit ' + url + ' to open the dashboard.'),
  )
  child.unref()
}

async function freePort() {
  const probe = createServer()
  try {
    return await listen(probe, 0)
  } finally {
    probe.close()
  }
}

async function payload(req) {
  let data = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    data += chunk
    if (data.length > 8192) throw Error('Request too large.')
  }
  if (!data) return {}
  const value = JSON.parse(data)
  if (!value || Array.isArray(value) || typeof value !== 'object')
    throw Error('Expected an object.')
  return value
}

export async function serve({
  entry,
  port,
  gamePort,
  project,
  autoOpen,
  interactive = autoOpen,
  dir = process.cwd(),
  config = preferences(dir),
}) {
  const assets = new Map([
    ['/', ['index.html', 'text/html']],
    ['/style.css', ['style.css', 'text/css']],
    ['/debug.js', ['debug.js', 'text/javascript']],
    ['/debug.css', ['debug.css', 'text/css']],
    ['/app.js', ['app.js', 'text/javascript']],
    ['/shortcuts.js', ['../runtime/visuals/shortcuts.js', 'text/javascript']],
    ['/experiments.js', ['experiments.js', 'text/javascript']],
    ['/experiments.css', ['experiments.css', 'text/css']],
  ])
  let session, unregister, stopping
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-src http://127.0.0.1:*; frame-ancestors 'none'",
    )
    const end = (status, data = '', type = 'text/plain') =>
      res
        .writeHead(status, { 'Content-Type': type + '; charset=utf-8' })
        .end(data)
    const authority = req.headers.host?.toLowerCase()
    if (
      !session ||
      (authority !== host + ':' + port && authority !== 'localhost:' + port)
    )
      return end(403)
    if (req.method === 'GET') {
      if (req.url === '/state')
        return end(
          200,
          JSON.stringify(session.view(req.headers['x-tscreeps-world'])),
          'application/json',
        )
      if (req.url.startsWith('/watches?')) {
        if (req.headers['x-tscreeps-session'] !== session.info.id)
          return end(409)
        const query = new URLSearchParams(req.url.slice('/watches?'.length))
        const frame = session.history(
          req.headers['x-tscreeps-world'],
          Number(query.get('generation')),
          Number(query.get('tick')),
        )
        return frame
          ? end(200, JSON.stringify(frame), 'application/json')
          : end(404)
      }
      if (req.url === '/atlas' && session.prepared)
        return end(200, JSON.stringify(atlas()), 'application/json')
      const asset = assets.get(req.url)
      if (asset) {
        try {
          return end(
            200,
            readFileSync(path.join(root, 'dashboard', asset[0])),
            asset[1],
          )
        } catch {
          return end(500, 'Dashboard asset unavailable')
        }
      }
    }
    if (req.method === 'POST' && req.url.startsWith('/control/')) {
      // Each dashboard alias can only control its own origin.
      if (
        req.headers.origin !== 'http://' + authority ||
        req.headers['x-tscreeps'] !== '1'
      )
        return end(403)
      const id = req.headers['x-tscreeps-session']
      if (stopping || (id !== undefined && id !== session.info.id))
        return end(409)
      const command = req.url.slice('/control/'.length)
      if (
        ['eval', 'pin', 'unpin'].includes(command) &&
        (!id || !req.headers['x-tscreeps-world'])
      )
        return end(409)
      if (command === 'stop') {
        res.setHeader('Connection', 'close')
        res.once('finish', () => server.closeAllConnections())
        void stop(true).then(
          () => end(204),
          () => end(500),
        )
        return
      }
      try {
        const result = await session.control(
          command,
          req.headers['x-tscreeps-world'],
          await payload(req),
        )
        if (!result) return end(409, 'World unavailable or busy. Try again.')
        if (result === true) return end(204)
        return end(200, JSON.stringify(result), 'application/json')
      } catch (err) {
        return end(400, err.message)
      }
    }
    end(404)
  })

  const probe = createServer()
  try {
    port = await listen(server, port)
    gamePort = await listen(probe, gamePort)
  } catch (err) {
    server.close()
    if (err.code === 'EADDRINUSE')
      throw Error(
        'Port ' +
          err.port +
          ' is busy. Use --port and --game-port to choose free ports.',
      )
    throw err
  } finally {
    probe.close()
  }

  const origin = 'http://' + host + ':' + port
  session = new Workspace({
    entry,
    port,
    gamePort,
    project,
    config,
    interactive,
    freePort,
    dir,
  })
  // pnpm and the terminal can both deliver an interrupt. Keep handlers
  // installed until the world, compiler and registration have been removed.
  function stop(reply = false) {
    return (stopping ??= (async () => {
      server.close()
      if (!reply) server.closeAllConnections()
      try {
        await session.close()
      } finally {
        process.off('SIGTERM', onSignal)
        process.off('SIGINT', onSignal)
        unregister?.()
      }
    })())
  }
  const onSignal = () => {
    void stop().catch((err) => {
      console.error(err.message)
      process.exitCode = 1
    })
  }
  process.on('SIGINT', onSignal)
  process.on('SIGTERM', onSignal)
  try {
    unregister = register(session.info)
  } catch (err) {
    await stop()
    throw err
  }
  console.log(
    '\n  TScreeps  ' +
      project +
      '\n  Dashboard   ' +
      origin +
      '\n  Game server http://' +
      host +
      ':' +
      gamePort +
      '\n  Watching    ' +
      entry +
      '\n  Ctrl+C stops all worlds on this dashboard. In another terminal, use pnpm run status or pnpm run stop.\n',
  )
  if (autoOpen) open(origin)
  try {
    await session.start()
  } catch (err) {
    await stop()
    throw err
  }
  return { session, stop }
}
