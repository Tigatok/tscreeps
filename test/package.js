import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { command, pkg, root } from '../cli/setup.js'

// The first game run may compile isolated-vm from source on a cold Windows
// runner. Keep the shorter timeout for scaffolding, builds and version checks.
const nativeTimeout = process.platform === 'win32' ? 420000 : 90000

// Exercise pnpm's scoped create resolution with the actual tarball, even for
// unreleased versions. Only this package comes from the loopback registry.
test(
  'pnpm create installs a versioned CLI in a standalone bot',
  { timeout: 90000 + nativeTimeout },
  async (t) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'tscreeps-release-'))
    t.after(() => rm(dir, { force: true, recursive: true, maxRetries: 3 }))
    const shell = process.platform === 'win32'
    await command('npm', ['pack', '--silent', '--ignore-scripts'], {
      cwd: root,
      shell,
      env: { ...process.env, npm_config_pack_destination: dir },
    })
    const filename =
      pkg.name.slice(1).replace('/', '-') + '-' + pkg.version + '.tgz'
    const tarball = await readFile(path.join(dir, filename))
    const integrity =
      'sha512-' + createHash('sha512').update(tarball).digest('base64')
    let downloads = 0
    const registry = createServer((req, res) => {
      if (req.method !== 'GET') return res.writeHead(405).end()
      if (req.url === '/pkg.tgz') {
        downloads++
        return res
          .writeHead(200, { 'Content-Type': 'application/octet-stream' })
          .end(tarball)
      }
      if (decodeURIComponent(req.url) !== '/' + pkg.name)
        return res.writeHead(404).end()
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          name: pkg.name,
          'dist-tags': { alpha: pkg.version },
          versions: {
            [pkg.version]: {
              ...pkg,
              dist: { tarball: url + '/pkg.tgz', integrity },
            },
          },
        }),
      )
    }).listen(0, '127.0.0.1')
    await once(registry, 'listening')
    t.after(() => registry.close())
    const url = 'http://127.0.0.1:' + registry.address().port
    const userconfig = path.join(dir, '.npmrc')
    await writeFile(userconfig, '@tigatok:registry=' + url + '/\n')
    await writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({ private: true, packageManager: pkg.packageManager }),
    )
    const run = (cwd, ...args) =>
      command('pnpm', args, {
        cwd,
        shell,
        timeout: args.includes('test:game') ? nativeTimeout : 90000,
        env: {
          ...process.env,
          npm_config_userconfig: userconfig,
          NPM_CONFIG_USERCONFIG: userconfig,
          npm_config_store_dir: path.join(dir, 'store'),
          XDG_CACHE_HOME: path.join(dir, 'cache'),
        },
      })
    await run(dir, 'create', '@tigatok/tscreeps@alpha', 'my-bot', '--agents')
    const bot = path.join(dir, 'my-bot')
    assert.ok(downloads > 0)
    const manifest = JSON.parse(await readFile(path.join(bot, 'package.json')))
    assert.equal(manifest.devDependencies[pkg.name], pkg.version)
    assert.ok(existsSync(path.join(bot, 'AGENTS.md')))
    assert.ok(!existsSync(path.join(bot, 'tscreeps-cli.tgz')))
    assert.equal(
      (await run(bot, 'exec', 'tscreeps', '--version')).split('\n').at(-1),
      pkg.version,
    )
    await run(bot, 'check')
    assert.ok(existsSync(path.join(bot, 'dist/main.js')))
    // An earlier project can opt in by referencing the installed types
    // without replacing its globals or regenerating the starter.
    await writeFile(
      path.join(bot, 'src/debug.d.ts'),
      '/// <reference types="@tigatok/create-tscreeps" />\n',
    )
    await run(bot, 'check')
    const result = JSON.parse(
      await run(bot, '--silent', 'test:game', '--ticks', '3', '--json'),
    )
    assert.equal(result.ok, true)
    assert.equal(JSON.parse(result.memory).runs, 3)
  },
)
