import * as esbuild from 'esbuild'
import path from 'node:path'
import { statSync } from 'node:fs'

export function entryFile(entry = 'src/main.ts') {
  if (!statSync(entry, { throwIfNoEntry: false })?.isFile())
    throw Error(
      'Cannot find ' +
        entry +
        '. Run from your bot directory or pass --entry path/to/main.ts.',
    )
  return path.resolve(entry)
}

function options(entry) {
  return {
    entryPoints: [entry],
    bundle: true,
    format: 'cjs',
    target: 'es2020',
    platform: 'neutral',
    mainFields: ['module', 'main'],
    outfile: 'dist/main.js',
    logLevel: 'silent',
  }
}

export async function build(entry, write = false) {
  const result = await esbuild.build({
    ...options(entry),
    write,
    sourcemap: write ? false : 'inline',
  })
  return result.outputFiles?.[0].text
}

export async function watch(entry, onBuild) {
  const first = Promise.withResolvers()
  const ctx = await esbuild.context({
    ...options(entry),
    write: false,
    sourcemap: 'inline',
    plugins: [
      {
        name: 'local',
        setup(builder) {
          builder.onEnd(async (result) => {
            if (result.errors.length) {
              const errors = await esbuild.formatMessages(result.errors, {
                kind: 'error',
                color: false,
              })
              onBuild({ error: errors.join('\n').trim() })
            } else {
              onBuild({ code: result.outputFiles[0].text })
            }
            first.resolve()
          })
        },
      },
    ],
  })
  await ctx.watch()
  await first.promise
  return ctx
}
