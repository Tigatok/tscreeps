import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import {
  copyFile,
  mkdir,
  mkdtemp,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export const root = fileURLToPath(new URL('../', import.meta.url))
export const pkg = JSON.parse(
  readFileSync(path.join(root, 'package.json'), 'utf8'),
)
export const runtime = path.join(root, 'runtime')
const lock = readFileSync(path.join(runtime, 'npm-shrinkwrap.json'))
export const version = JSON.parse(lock).packages[''].dependencies.xxscreeps
const hash = createHash('sha256').update(lock).digest('hex').slice(0, 12)

export function engineNode() {
  if (process.versions.node.split('.')[0] === '24') return process.execPath
  const dir = path.join(
    process.env.NVM_DIR || path.join(homedir(), '.nvm'),
    'versions/node',
  )
  if (existsSync(dir)) {
    const v = readdirSync(dir)
      .filter((s) => /^v24\.\d+\.\d+$/.test(s))
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))[0]
    if (v && existsSync(path.join(dir, v, 'bin/node')))
      return path.join(dir, v, 'bin/node')
  }
  throw Error(
    'XXScreeps needs Node 24. Run nvm install 24 and nvm use 24, then retry.',
  )
}

export function command(bin, args, options = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args, {
      ...options,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let out = ''
    const collect = (data) => {
      out = (out + data).slice(-6000)
    }
    proc.stdout.on('data', collect)
    proc.stderr.on('data', collect)
    proc.once('error', reject)
    proc.once('close', (code) => {
      if (code === 0) resolve(out.trim())
      else
        reject(
          Error(
            out.trim() || path.basename(bin) + ' exited with status ' + code,
          ),
        )
    })
  })
}

export const cache = path.resolve(
  '.tscreeps',
  'xx-' + hash + '-' + process.platform + '-' + process.arch + '-node24',
)
export const isReady = () =>
  [
    '.ready',
    'node_modules/xxscreeps/xxscreeps.js',
    'node_modules/isolated-vm/out/isolated_vm.node',
    'node_modules/xxscreeps-mod-client/index.js',
  ].every((f) => existsSync(path.join(cache, f)))

// npm provides the locked, isolated native install for both pnpm and npm projects.
// Prepare it off to the side so concurrent runs never see a half-installed engine.
export async function ensureEngine(report, signal) {
  const node = engineNode()
  if (isReady()) return
  report('Installing XXScreeps ' + version + ' and the browser client')
  const parent = path.dirname(cache)
  await mkdir(parent, { recursive: true })
  const dir = await mkdtemp(path.join(parent, 'setup-'))
  try {
    for (const file of ['package.json', 'npm-shrinkwrap.json'])
      await copyFile(path.join(runtime, file), path.join(dir, file))
    const env = {
      ...process.env,
      PATH: path.dirname(node) + path.delimiter + process.env.PATH,
    }
    for (const key of Object.keys(env))
      if (
        /^npm_(execpath|node_execpath|config_(user_agent|prefix|global|node_linker|ignore_scripts|local_prefix))$/i.test(
          key,
        )
      )
        delete env[key]
    const prefix = path.dirname(path.dirname(node))
    if (existsSync(path.join(prefix, 'include/node/node.h')))
      env.npm_config_nodedir = prefix
    const npm = (args) =>
      command('npm', args, {
        cwd: dir,
        env,
        signal,
        shell: process.platform === 'win32',
      })
    await npm(['install', '--ignore-scripts', '--no-fund', '--no-audit'])
    report('Preparing the native sandbox')
    await npm(['rebuild', 'isolated-vm', 'ivm-inspect'])
    await command(
      node,
      ['--no-node-snapshot', '-e', "require('isolated-vm')"],
      { cwd: dir, signal },
    )
    await writeFile(path.join(dir, '.ready'), version)
    try {
      await rename(dir, cache)
    } catch (err) {
      if (!isReady()) throw err
    }
    if (!isReady())
      throw Error(
        'Native runtime incomplete. Check Node 24, npm 11 and C++ build tools.',
      )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
