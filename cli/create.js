import { existsSync } from 'node:fs'
import { copyFile, mkdir, readdir, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { root, pkg, command } from './setup.js'

export async function create(
  dir,
  { pm, install, agents, local = existsSync(path.join(root, '.git')) },
) {
  const target = path.resolve(dir)
  if (!['pnpm', 'npm'].includes(pm))
    throw Error('Choose --pm pnpm or --pm npm.')
  if (existsSync(target) && (await readdir(target)).length)
    throw Error(
      'Choose an empty directory. To run an existing bot, use dev --entry path/to/main.ts.',
    )
  const run = (bin, args, cwd, env) =>
    command(bin, args, { cwd, env, shell: process.platform === 'win32' })
  await mkdir(path.join(target, 'src'), { recursive: true })
  const copy = (from, to = from) =>
    copyFile(path.join(root, from), path.join(target, to))
  for (const f of [
    'src/main.ts',
    'src/globals.d.ts',
    'src/debug.d.ts',
    '.nvmrc',
    'tsconfig.json',
  ])
    await copy(f)
  await copy('bot/README.md', 'README.md')
  if (agents) await copy('bot/AGENTS.md', 'AGENTS.md')
  // Source checkouts and --local can create bots before a release exists.
  let cli = pkg.version
  if (local) {
    // Pass the destination through the environment, never a shell argument.
    await run('npm', ['pack', '--silent', '--ignore-scripts'], root, {
      ...process.env,
      npm_config_pack_destination: target,
    })
    const archive =
      pkg.name.replace('@', '').replace('/', '-') + '-' + pkg.version + '.tgz'
    await rename(
      path.join(target, archive),
      path.join(target, 'tscreeps-cli.tgz'),
    )
    cli = 'file:tscreeps-cli.tgz'
  }
  const manifest = {
    name:
      path
        .basename(target)
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '-') || 'my-bot',
    private: true,
    type: 'module',
    ...(pm === 'pnpm' ? { packageManager: pkg.packageManager } : {}),
    scripts: {
      dev: 'tscreeps dev',
      status: 'tscreeps status',
      stop: 'tscreeps stop',
      restart: 'tscreeps restart',
      doctor: 'tscreeps doctor',
      check: 'tsc --noEmit && tscreeps build',
      build: 'tscreeps build',
      'test:game': 'tscreeps test',
    },
    devDependencies: { ...pkg.devDependencies, [pkg.name]: cli },
  }
  await writeFile(
    path.join(target, 'package.json'),
    JSON.stringify(manifest, null, 2) + '\n',
  )
  await writeFile(
    path.join(target, '.gitignore'),
    'node_modules/\ndist/\n.tscreeps/\n*.nw\n.env\n.screeps.json\n',
  )
  if (install) {
    console.log('Installing project dependencies with ' + pm + '…')
    await run(pm, ['install'], target)
  }
  const prefix = pm === 'pnpm' ? 'pnpm' : 'npm run'
  console.log(
    'Created ' +
      target +
      '\n  cd ' +
      JSON.stringify(dir) +
      '\n' +
      (install ? '' : '  ' + pm + ' install\n') +
      '  ' +
      prefix +
      ' dev',
  )
}
