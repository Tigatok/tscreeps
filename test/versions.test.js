import assert from 'node:assert/strict'
import test from 'node:test'
import path from 'node:path'
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { build, mapError } from '../cli/build.js'
import { versions } from '../cli/versions.js'
import { defaultWorld } from '../cli/settings.js'

test('Git archive is opt-in and preserves the user branch, staged files and working tree', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'tscreeps git-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const git = (...args) =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim()
  git('init', '-q')
  const entry = path.join(dir, 'main.ts')
  await writeFile(entry, '// staged')
  git('add', 'main.ts')
  const original = 'export function loop(){throw Error("snapshot")}'
  await writeFile(entry, original)
  const snapshot = { ...(await build(entry)), revision: 1 }
  const head = git('symbolic-ref', 'HEAD')
  const store = await versions(dir)
  const state = { ...defaultWorld, entry: 'main.ts' }
  const repo = path.join(dir, '.tscreeps/versions/history.git')
  const first = await store.save('Before Git', snapshot, state, false)
  assert.equal(first.commit, undefined)
  assert.ok(!existsSync(repo))
  const saved = await store.save('One', snapshot, state, true)
  await store.save('Two', snapshot, state, true)
  assert.equal(git('--git-dir=' + repo, 'rev-list', '--count', 'HEAD'), '2')
  assert.equal(
    git('--git-dir=' + repo, 'show', saved.commit + ':main.js'),
    snapshot.code.trim(),
  )
  assert.equal(git('symbolic-ref', 'HEAD'), head)
  assert.equal(git('show', ':main.ts'), '// staged')
  assert.equal(await readFile(entry, 'utf8'), original)
  assert.equal(git('for-each-ref'), '')
  assert.ok(!existsSync(path.join(dir, '.git/refs/heads/main')))
  const loaded = await (await versions(dir)).load(saved.id)
  assert.deepEqual(loaded.map.payload, snapshot.map.payload)
  assert.equal(loaded.code, snapshot.code)
  const line =
    loaded.code.split('\n').findIndex((l) => l.includes('throw Error')) + 1
  assert.match(mapError('    at loop (main:' + line + ':9)', loaded.map), /main.ts:1:/)
  await assert.rejects(store.save('One', snapshot, state, true), /unique/)
  await assert.rejects(store.load('../../oops'), /Unknown/)
})
