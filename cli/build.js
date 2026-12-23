import * as esbuild from 'esbuild'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { SourceMap } from 'node:module'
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

// Retain each source map alongside the corresponding bundle in the CLI.
// Never send TypeScript sources or a large base64 comment to the game.
function bundle(files) {
  const mapFile = files.find((f) => f.path.endsWith('.map'))
  const payload = JSON.parse(mapFile.text)
  payload.sources = payload.sources.map((file) =>
    path
      .relative(process.cwd(), path.resolve(path.dirname(mapFile.path), file))
      .replaceAll('\\', '/'),
  )
  return {
    code: files.find((f) => f.path.endsWith('.js')).text,
    map: new SourceMap(payload),
  }
}

export function mapError(text, map) {
  if (!map) return text
  return text.replace(
    /^(\s*at (?:[^\n(]*\()?)(?:main(?:\.js)?):(\d+):(\d+)(?=\)?\s*$)/gm,
    (raw, prefix, line, column) => {
      const entry = map.findEntry(Number(line) - 1, Number(column) - 1)
      if (!entry.originalSource) return raw
      return (
        prefix +
        entry.originalSource +
        ':' +
        (entry.originalLine + 1) +
        ':' +
        (entry.originalColumn + 1)
      )
    },
  )
}

export async function build(entry, write = false) {
  const result = await esbuild.build({
    ...options(entry),
    write,
    inject: [fileURLToPath(new URL('./no-debug.js', import.meta.url))],
    sourcemap: write ? false : 'external',
    sourcesContent: false,
  })
  if (!write) return bundle(result.outputFiles)
}

export async function watch(entry, onBuild) {
  const first = Promise.withResolvers()
  const ctx = await esbuild.context({
    ...options(entry),
    write: false,
    sourcemap: 'external',
    sourcesContent: true,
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
              onBuild(bundle(result.outputFiles))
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
