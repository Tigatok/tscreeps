import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { SourceMap } from 'node:module'
import path from 'node:path'

// A private, local Git history for compiled snapshots. Never use the caller's
// repository, identity, Git index, hooks, filters or remotes.
async function archive(directory, snapshot) {
  const repo = path.join(directory, 'history.git')
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)),
  )
  Object.assign(env, {
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
    GIT_AUTHOR_NAME: 'TScreeps',
    GIT_AUTHOR_EMAIL: 'tscreeps@localhost',
    GIT_COMMITTER_NAME: 'TScreeps',
    GIT_COMMITTER_EMAIL: 'tscreeps@localhost',
  })
  const git = async (args, input) => {
    const processResult = promisify(execFile)(
      'git',
      ['-c', 'core.hooksPath=' + path.join(directory, 'no-hooks'), ...args],
      { env, cwd: directory, timeout: 10000 },
    )
    processResult.child.stdin.on('error', () => {})
    processResult.child.stdin.end(input)
    return (await processResult).stdout.trim()
  }
  await git(['init', '--bare', '--initial-branch=main', repo])
  const run = (args, input) => git(['--git-dir=' + repo, ...args], input)
  const { code, map, ...meta } = snapshot
  const entries = []
  for (const [name, data] of [
    ['main.js', code],
    ['main.js.map', JSON.stringify(map)],
    ['baseline.json', JSON.stringify(meta, null, 2)],
  ]) {
    const hash = await run(['hash-object', '-w', '--stdin'], data)
    entries.push('100644 blob ' + hash + '\t' + name + '\n')
  }
  const tree = await run(['mktree'], entries.join(''))
  const ref = 'refs/heads/main'
  const parent = await run(['for-each-ref', '--format=%(objectname)', ref])
  const commit = await run([
    'commit-tree',
    tree,
    ...(parent ? ['-p', parent] : []),
    '-m',
    'Save ' + meta.name,
  ])
  await run(['update-ref', ref, commit, parent])
  return commit
}

export async function versions(dir = process.cwd()) {
  const directory = path.join(dir, '.tscreeps', 'versions')
  const file = (id) => path.join(directory, id + '.json')
  const list = []
  const files = await readdir(directory).catch((err) => {
    if (err.code !== 'ENOENT') throw err
    return []
  })
  for (const name of files) {
    if (!/^[a-f0-9-]{36}\.json$/.test(name)) continue
    try {
      const {
        id,
        name: label,
        created,
        entry,
        revision,
        world,
        commit,
      } = JSON.parse(await readFile(path.join(directory, name), 'utf8'))
      if (
        name === id + '.json' &&
        typeof label === 'string' &&
        typeof world?.room === 'string' &&
        world.spawn
      )
        list.push({ id, name: label, created, entry, revision, world, commit })
    } catch {
      console.warn('Could not read baseline ' + name)
    }
  }
  list.sort((a, b) => b.created - a.created)
  return {
    list,
    async save(name, build, state, git) {
      if (
        typeof name !== 'string' ||
        !name.trim() ||
        name.length > 60 ||
        /[\x00-\x1f]/.test(name)
      )
        throw Error('Enter a baseline name of 1–60 characters.')
      name = name.trim()
      if (list.some((item) => item.name === name))
        throw Error('Choose a unique baseline name.')
      const meta = {
        id: randomUUID(),
        name,
        created: Date.now(),
        entry: state.entry,
        revision: build.revision,
        world: { room: state.room, spawn: state.spawn },
      }
      const data = { code: build.code, map: build.map.payload }
      await mkdir(directory, { recursive: true })
      if (git) {
        try {
          meta.commit = await archive(directory, { ...meta, ...data })
        } catch (err) {
          throw Error(
            'Could not archive baseline in Git. Check Git or disable Git history in Settings. ' +
              (err.code || ''),
          )
        }
      }
      const target = file(meta.id)
      await writeFile(target + '.tmp', JSON.stringify({ ...meta, ...data }), {
        flag: 'wx',
        mode: 0o600,
      })
      await rename(target + '.tmp', target)
      list.unshift(meta)
      return meta
    },
    async load(id) {
      const meta = list.find((item) => item.id === id)
      if (!meta) throw Error('Unknown baseline.')
      const { code, map } = JSON.parse(await readFile(file(meta.id), 'utf8'))
      return { ...meta, code, map: new SourceMap(map) }
    },
  }
}
