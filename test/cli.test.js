import assert from 'node:assert/strict'
import test from 'node:test'
import path from 'node:path'
import os from 'node:os'
import { mkdtemp, readFile, rm, readdir, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { root, pkg } from '../cli/setup.js'

function cli(cwd, ...args) {
  return spawnSync(process.execPath, [path.join(root, 'index.js'), ...args], {
    cwd,
    encoding: 'utf8',
  })
}

async function sandbox(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'tscreeps test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('create produces a portable bot with optional agent instructions and refuses to overwrite it', async (t) => {
  const cwd = await sandbox(t)
  const dir = path.join(cwd, 'Example Bot')
  const result = cli(
    cwd,
    'Example Bot',
    '--pm',
    'pnpm',
    '--agents',
    '--local',
    '--no-install',
  )
  assert.equal(result.status, 0, result.stderr)
  const manifest = JSON.parse(await readFile(path.join(dir, 'package.json')))
  assert.equal(manifest.packageManager, pkg.packageManager)
  assert.equal(manifest.devDependencies[pkg.name], 'file:tscreeps-cli.tgz')
  assert.equal(manifest.scripts.dev, 'tscreeps dev')
  for (const cmd of ['status', 'stop', 'restart'])
    assert.equal(manifest.scripts[cmd], 'tscreeps ' + cmd)
  assert.deepEqual((await readdir(dir)).sort(), [
    '.gitignore',
    '.nvmrc',
    'AGENTS.md',
    'README.md',
    'package.json',
    'src',
    'tsconfig.json',
    'tscreeps-cli.tgz',
  ])
  assert.equal((await readFile(path.join(dir, '.nvmrc'), 'utf8')).trim(), '24')
  assert.match(
    await readFile(path.join(dir, 'src/main.ts'), 'utf8'),
    /export function loop/,
  )
  assert.match(
    cli(cwd, 'create', dir, '--no-install').stderr,
    /empty directory/,
  )
  assert.equal(cli(dir, 'build').status, 0)
  assert.match(
    await readFile(path.join(dir, 'dist/main.js'), 'utf8'),
    /module.exports/,
  )
  const doctor = cli(dir, 'doctor', '--json')
  assert.equal(JSON.parse(doctor.stdout).found, true)
})
test('npm scaffolding does not opt into AI tooling', async (t) => {
  const cwd = await sandbox(t)
  const result = cli(cwd, 'create', 'hello', '--pm', 'npm', '--no-install')
  assert.equal(result.status, 0, result.stderr)
  assert.ok(!(await readdir(path.join(cwd, 'hello'))).includes('AGENTS.md'))
  assert.ok(
    !JSON.parse(await readFile(path.join(cwd, 'hello', 'package.json')))
      .packageManager,
  )
})
test('invalid input fails before starting the engine', async (t) => {
  const cwd = await sandbox(t)
  assert.match(cli(cwd, 'dev').stderr, /Cannot find/)
  await writeFile(path.join(cwd, 'bot.ts'), 'export function loop() {}')
  for (const args of [
    ['create'],
    ['deploy'],
    ['init', 'x', 'y'],
    ['create', 'bot', '--pm', 'foo'],
    ['status', '--port', '-5'],
    ['stop'],
    ['restart'],
    ['dev', '--entry', 'bot.ts', '--port', '0'],
    ['test', '--entry', 'bot.ts', '--ticks', '-1'],
  ]) {
    const result = cli(cwd, ...args, '--json')
    assert.equal(result.status, 1)
    assert.equal(JSON.parse(result.stdout).ok, false)
  }
  assert.deepEqual(await readdir(cwd), ['bot.ts'])
})
