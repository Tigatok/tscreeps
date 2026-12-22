import http from 'node:http'
import { createServer } from 'node:net'
import { spawn } from 'node:child_process'
import path from 'node:path'
import { readFileSync } from 'node:fs'
import { root } from './setup.js'
import { Session } from './session.js'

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

export async function serve({ entry, port, gamePort, project, autoOpen }) {
  const assets = new Map([
    ['/', ['index.html', 'text/html']],
    ['/style.css', ['style.css', 'text/css']],
    ['/app.js', ['app.js', 'text/javascript']],
  ])
  let session
  const server = http.createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-src http://127.0.0.1:" +
        gamePort +
        "; frame-ancestors 'none'",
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
        return end(200, JSON.stringify(session.state), 'application/json')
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
      return end(session.action(req.url.slice('/control/'.length)) ? 204 : 409)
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
  session = new Session(entry, port, gamePort, project)
  let stopping = false
  const stop = async () => {
    if (stopping) return
    stopping = true
    process.off('SIGTERM', stop)
    process.off('SIGINT', stop)
    server.close()
    server.closeAllConnections()
    await session.close()
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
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
      '\n  Ctrl+C stops this disposable world.\n',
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
