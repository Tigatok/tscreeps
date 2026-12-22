#!/usr/bin/env node
import { parseArgs } from 'node:util'
import path from 'node:path'
import { existsSync } from 'node:fs'
import { engineNode, isReady, pkg, version } from './cli/setup.js'
import { create } from './cli/create.js'
import { build, entryFile } from './cli/build.js'
import { testBot } from './cli/test.js'
import { serve } from './cli/server.js'
import { preferences } from './cli/settings.js'
import { manage } from './cli/control.js'

const help = `TScreeps · local TypeScript tools for Screeps World

  tscreeps create <directory> [--pm npm|pnpm] [--no-install] [--agents] [--local]
  tscreeps dev [--entry src/main.ts] [--port 43140] [--game-port 43141] [--no-open]
  tscreeps test [--entry src/main.ts] [--ticks 100] [--json]
  tscreeps build [--entry src/main.ts]
  tscreeps doctor [--json]
  tscreeps status|stop|restart [--port 43140] [--json]

Stop closes every world. Restart resets the primary world. Saved baselines persist.
Use --local to bundle a copy of this CLI instead of installing it from npm.

A directory name alone also creates a bot. Dev and test use isolated local worlds.
The first run prepares XXScreeps with Node 24 and npm. No Steam account required.`
const args = process.argv.slice(2).filter((a) => a !== '--')
const flag = { type: 'boolean' },
  value = { type: 'string' }
function port(raw, fallback) {
  const n = Number(raw ?? fallback)
  if (!Number.isInteger(n) || n < 1024 || n > 65535)
    throw Error('Choose a port from 1024 to 65535.')
  return n
}
async function main() {
  const { values: v, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      help: { ...flag, short: 'h' },
      version: { ...flag, short: 'v' },
      agents: flag,
      local: flag,
      'no-install': flag,
      'no-open': flag,
      json: flag,
      pm: value,
      entry: value,
      port: value,
      'game-port': value,
      ticks: value,
    },
  })
  const [cmd, dir] = positionals
  if (v.version) return console.log(pkg.version)
  if (v.help || cmd === 'help' || !cmd) return console.log(help)
  if (['status', 'stop', 'restart'].includes(cmd)) {
    if (dir) throw Error('Choose a running dashboard with --port.')
    return manage(cmd, v.port === undefined ? undefined : port(v.port), v.json)
  }
  if (cmd === 'deploy')
    throw Error(
      'Use dev to run locally or build to generate dist/main.js. Remote deployment is not available.',
    )
  if (
    cmd === 'create' ||
    cmd === 'init' ||
    !['test', 'build', 'dev', 'doctor'].includes(cmd)
  ) {
    const explicit = cmd === 'create' || cmd === 'init'
    const target = explicit ? dir : cmd
    if (!target || positionals.length !== (explicit ? 2 : 1)) throw Error(help)
    const pm =
      v.pm ||
      (process.env.npm_config_user_agent?.startsWith('pnpm/') ? 'pnpm' : 'npm')
    return create(target, {
      pm,
      install: !v['no-install'],
      agents: v.agents,
      local: v.local,
    })
  }
  if (dir) throw Error('Use --entry to choose a bot file.')
  if (cmd === 'doctor') {
    const entry = v.entry || preferences().values.entry
    const info = {
      cli: pkg.version,
      node: process.version,
      engineNode: engineNode(),
      engine: 'xxscreeps@' + version,
      installed: isReady(),
      entry,
      found: existsSync(entry),
    }
    if (!info.found) process.exitCode = 1
    return console.log(
      v.json
        ? JSON.stringify(info)
        : Object.entries(info)
            .map(([k, v]) => k.padEnd(14) + v)
            .join('\n'),
    )
  }
  const config = preferences()
  const entry = entryFile(v.entry ?? config.values.entry)
  if (cmd === 'build') {
    await build(entry, true)
    return console.log('Built dist/main.js')
  }
  if (cmd === 'test')
    return testBot(entry, Number(v.ticks ?? 100), v.json, config.values.world)
  const dashboard = port(v.port, 43140)
  const game = port(v['game-port'], dashboard + 1)
  return serve({
    config,
    entry,
    port: dashboard,
    gamePort: game,
    project: path.basename(process.cwd()),
    autoOpen: !v['no-open'] && !process.env.CI,
  })
}
main().catch((err) => {
  if (args.includes('--json'))
    console.log(JSON.stringify({ ok: false, error: err.message }))
  else console.error(err.message)
  process.exitCode = 1
})
